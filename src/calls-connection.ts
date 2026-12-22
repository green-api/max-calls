import { CallEndedError } from './call-end';
import { ReconnectingSocket } from './reconnecting-socket';
import { GreenApiRestClient } from './rest-client';
import { BridgeOptions, CallInfo, CallRecord, CallState, CallStateKind } from './types';

const CALL_STATE_KINDS: ReadonlySet<CallStateKind> = new Set(['inc-call', 'out-call', 'on-call']);

function isCallState(kind: CallStateKind): boolean {
  return CALL_STATE_KINDS.has(kind);
}

const CALL_NOT_FOUND_CLOSE = 4404;
const LEG_TAKEN_CLOSE = 4409;
const LEG_TAKEN_MESSAGES: ReadonlySet<string> = new Set([
  'call is held by another operator',
  'call is taken by another operator',
]);
const OPEN_TIMEOUT_MS = 10_000;
const ENDED_CALLS_KEPT = 32;

export interface CallsConnectionEventMap {
  connect: CustomEvent<undefined>;
  /**
   * `permanent` means the server refused rather than the link dropping: calls are not in
   * the instance's plan, or they are switched off. There will be no reconnect, and this
   * connection can no longer place calls — make a new one.
   */
  disconnect: CustomEvent<{ reason: string; code?: number; permanent?: boolean }>;
  state: CustomEvent<CallState>;
  /** A new incoming call, whether or not other calls are running. `info.id` is its `callId`. */
  'incoming-call': CustomEvent<CallInfo>;
  /**
   * Every call of the instance, the earliest first, each time any of them changes. Fired on
   * a connection opened without a `callId`, for an instance allowed several calls at once.
   */
  calls: CustomEvent<CallRecord[]>;
  /**
   * The call this connection followed is over. On a connection opened without a `callId`
   * that is the main call: when another call is still running, it becomes the main one and
   * `state` shows it next.
   *
   * `reason` says whose decision it was: `call-ended` — the server ended the call (the
   * peer, a timeout, another device); `connection-lost` — our own socket dropped.
   * `cause` is the server's word from the `idle` frame (see `CallState.reason`) when there
   * was one: `hungup`, `rejected`, `busy`… It is absent on `connection-lost`.
   */
  'end-call': CustomEvent<{
    reason: 'call-ended' | 'connection-lost';
    cause?: string;
    callId?: string;
  }>;
  /**
   * The microphone, and the camera once it is on. Fired again with the same stream whenever
   * the camera is turned on or off, so a preview can follow it.
   */
  'local-stream-ready': CustomEvent<MediaStream>;
  /**
   * What the call sends us, as one stream: the audio and the picture of the first video
   * slot. Fired once per track that joins the stream.
   */
  'remote-stream-ready': CustomEvent<MediaStream>;
  /**
   * One video slot of the bridge, each in a stream of its own. A call with one peer has
   * slot 0 only; a group call fills as many slots as `videoSlots` asked for.
   */
  'remote-video-ready': CustomEvent<{ slot: number; stream: MediaStream }>;
  'remote-video': CustomEvent<MediaStream>;
  'camera-unavailable': CustomEvent<{ message: string }>;
  /**
   * The camera stopped on its own: unplugged, taken by another application, cut off by the
   * browser. The picture is no longer sent, but the call still believes the camera is on:
   * tell it with `GreenApiVoipClient.stopVideo`, or start the camera again.
   */
  'camera-ended': CustomEvent<undefined>;
  error: CustomEvent<{ message: string }>;
  taken: CustomEvent<{ callId?: string }>;
}

export interface CallsConnection extends EventTarget {
  addEventListener<K extends keyof CallsConnectionEventMap>(
    type: K,
    listener: (this: CallsConnection, ev: CallsConnectionEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener<K extends keyof CallsConnectionEventMap>(
    type: K,
    listener: (this: CallsConnection, ev: CallsConnectionEventMap[K]) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

/** The state as a connection opened for one call receives it. */
type BoundCallState = Omit<Partial<CallRecord>, 'state'> & {
  callId: string;
  state: CallStateKind;
  reason?: string;
};

type RtcMessage =
  | { type: 'state'; state: CallState | BoundCallState }
  | { type: 'calls'; calls: CallRecord[] }
  | { type: 'answer'; answer: RTCSessionDescriptionInit }
  | { type: 'ice-candidate'; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string };

function toCallState(raw: CallState | BoundCallState): CallState {
  if (!('callId' in raw)) return raw;
  const state: CallState = { state: raw.state };
  if (raw.state !== 'idle') state.info = { id: raw.callId, wid: raw.wid ?? '', name: '' };
  if (raw.reason) state.reason = raw.reason;
  if (raw.video) state.video = true;
  if (raw.videoOrientation !== undefined) state.videoOrientation = raw.videoOrientation;
  if (raw.videoRequested) state.videoRequested = true;
  return state;
}

export class CallsConnection extends EventTarget {
  readonly #rest: GreenApiRestClient;
  readonly #socket: ReconnectingSocket;
  readonly #callId: string | undefined;
  #state: CallState | null = null;
  #calls: CallRecord[] = [];
  /** Incoming calls already reported with `incoming-call`. */
  readonly #announced = new Set<string>();
  #peerConnection: RTCPeerConnection | null = null;
  #localStream: MediaStream | null = null;
  #videoTransceivers: RTCRtpTransceiver[] = [];
  #cameraTrack: MediaStreamTrack | null = null;
  // A bridge raised again after a socket drop has to come back the same.
  #videoSlots = 1;
  #cameraWanted = false;
  #pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  #remoteDescriptionSet = false;
  #pendingBridge: { resolve: () => void; reject: (error: Error) => void } | null = null;
  // The bridge was up when the socket dropped: on reconnect, if the call is still running
  // on the server, WebRTC has to be re-established by us.
  #resumePending = false;
  /** The error frame has already told the listener why the server is closing the socket. */
  #refusalReported = false;
  #greeted = false;
  #refusal: string | undefined;
  #taken = false;
  readonly #ended: Map<string, string | undefined>;

  public constructor(
    rest: GreenApiRestClient,
    callId?: string,
    ended = new Map<string, string | undefined>(),
  ) {
    super();
    this.#rest = rest;
    this.#callId = callId || undefined;
    this.#ended = ended;
    this.#socket = new ReconnectingSocket(
      rest.buildWsUrl('callsRtc', callId ? `?callId=${encodeURIComponent(callId)}` : ''),
    );
    this.#socket.addEventListener('connect', () => this.dispatchEvent(new CustomEvent('connect')));
    this.#socket.addEventListener('disconnect', (event) =>
      this.#onSocketDisconnect(event.detail.reason, event.detail.code, event.detail.permanent),
    );
    this.#socket.addEventListener(
      'message',
      (event) => void this.#onMessage(event.detail as RtcMessage),
    );
  }

  public get state(): CallState | null {
    return this.#state;
  }

  /** The call this connection was opened for; `undefined` when it follows the main call. */
  public get callId(): string | undefined {
    return this.#callId;
  }

  /** Every call of the instance as the last `calls` event listed them. */
  public get calls(): CallRecord[] {
    return this.#calls;
  }

  /** Whether a WebRTC bridge is up right now (not merely an active call on the server). */
  public get hasAudioBridge(): boolean {
    return this.#peerConnection !== null;
  }

  /** The same as `hasAudioBridge`. */
  public get hasVideoBridge(): boolean {
    return this.#peerConnection !== null && this.#videoTransceivers.length > 0;
  }

  /** Whether our camera is being sent right now. */
  public get cameraOn(): boolean {
    return this.#cameraTrack !== null;
  }

  /** The same as `startBridge()` without options. */
  public startAudioBridge(): Promise<void> {
    return this.startBridge();
  }

  /** Raises the WebRTC bridge of the call. Resolves once the server has answered. */
  public startBridge(options: BridgeOptions = {}): Promise<void> {
    if (this.#peerConnection || this.#pendingBridge) {
      return Promise.reject(new Error('Audio bridge already starting or active'));
    }
    if (this.#callId && this.#ended.has(this.#callId)) {
      return Promise.reject(new CallEndedError(this.#ended.get(this.#callId)));
    }
    const camera = Boolean(options.video || options.camera);
    const force = Boolean(options.force);
    this.#videoSlots = Math.max(1, Math.floor(options.videoSlots ?? 1)) || 1;
    this.#cameraWanted = camera;
    return new Promise<void>((resolve, reject) => {
      const pending = { resolve, reject };
      this.#pendingBridge = pending;
      this.#startBridgeInternal(camera, force, pending).catch((error: unknown) => {
        if (this.#pendingBridge !== pending) return;
        this.#pendingBridge = null;
        this.#teardownBridge(false);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  public async stopAudioBridge(): Promise<void> {
    this.#resumePending = false;
    this.#teardownBridge(true);
  }

  public async setCamera(on: boolean): Promise<void> {
    if (!this.#peerConnection) {
      throw new Error('No bridge to put the camera on');
    }
    await (on ? this.startCamera() : this.stopCamera());
  }

  /** Turns the camera on. The call is told separately, with `GreenApiVoipClient.startVideo`. */
  public async startCamera(): Promise<void> {
    this.#cameraWanted = true;
    try {
      await this.#attachCamera();
    } catch (error) {
      this.#cameraWanted = false;
      throw error;
    }
  }

  /** Turns the camera off. The call is told separately, with `GreenApiVoipClient.stopVideo`. */
  public async stopCamera(): Promise<void> {
    this.#cameraWanted = false;
    const track = this.#cameraTrack;
    if (!track) return;
    this.#cameraTrack = null;
    await this.#videoTransceivers[0]?.sender.replaceTrack(null);
    track.stop();
    this.#localStream?.removeTrack(track);
    if (this.#localStream) {
      this.dispatchEvent(new CustomEvent('local-stream-ready', { detail: this.#localStream }));
    }
  }

  public close(): void {
    this.#resumePending = false;
    const pending = this.#pendingBridge;
    this.#pendingBridge = null;
    this.#teardownBridge(false);
    pending?.reject(new Error('Connection closed'));
    this.#socket.close();
  }

  async #startBridgeInternal(camera: boolean, force: boolean, pending: object): Promise<void> {
    const localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (this.#pendingBridge !== pending) {
      localStream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.#localStream = localStream;
    this.dispatchEvent(new CustomEvent('local-stream-ready', { detail: localStream }));

    const iceServers = await this.#rest.get<RTCIceServer[]>('callsGetIceServers');
    if (this.#pendingBridge !== pending) return;
    const pc = new RTCPeerConnection({ iceServers });
    this.#peerConnection = pc;
    this.#remoteDescriptionSet = false;
    this.#pendingRemoteCandidates = [];

    for (const track of localStream.getTracks()) {
      pc.addTrack(track, localStream);
    }
    // Video is negotiated up front and the camera is put on the sender later: turning it on
    // or off in the middle of a call then needs no new offer.
    this.#videoTransceivers = [
      pc.addTransceiver('video', { direction: 'sendrecv', streams: [localStream] }),
    ];
    for (let slot = 1; slot < this.#videoSlots; slot++) {
      this.#videoTransceivers.push(pc.addTransceiver('video', { direction: 'recvonly' }));
    }
    pc.addEventListener('icecandidate', (event) => {
      if (event.candidate) {
        this.#socket.send({ type: 'ice-candidate', candidate: event.candidate.toJSON() });
      }
    });
    // The tracks of the call arrive in separate streams; they are gathered into one, so a
    // single element plays the call.
    const remoteStream = new MediaStream();
    pc.addEventListener('track', (event) => {
      const slot = this.#videoTransceivers.indexOf(event.transceiver);
      if (slot >= 0) {
        const stream = new MediaStream([event.track]);
        this.dispatchEvent(new CustomEvent('remote-video-ready', { detail: { slot, stream } }));
        if (slot === 0) this.dispatchEvent(new CustomEvent('remote-video', { detail: stream }));
      }
      if (slot > 0) return;
      remoteStream.addTrack(event.track);
      this.dispatchEvent(new CustomEvent('remote-stream-ready', { detail: remoteStream }));
    });

    if (camera) {
      // A camera that cannot be opened must not cost the call its audio.
      await this.#attachCamera().catch((error: unknown) => {
        if (this.#peerConnection !== pc) return;
        this.#cameraWanted = false;
        this.dispatchEvent(
          new CustomEvent('camera-unavailable', {
            detail: { message: error instanceof Error ? error.message : String(error) },
          }),
        );
      });
    }

    await this.#whenOpen();
    if (this.#peerConnection !== pc) return;

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.#socket.send(force ? { type: 'offer', offer, force: true } : { type: 'offer', offer });
  }

  #whenOpen(): Promise<void> {
    if (this.#socket.connected) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const onConnect = (): void => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.#socket.removeEventListener('connect', onConnect);
        reject(new Error('The calls socket did not open'));
      }, OPEN_TIMEOUT_MS);
      this.#socket.addEventListener('connect', onConnect, { once: true });
    });
  }

  async #attachCamera(): Promise<void> {
    const pc = this.#peerConnection;
    const sender = this.#videoTransceivers[0]?.sender;
    if (!pc || !sender) {
      throw new Error('No bridge to put the camera on');
    }
    if (this.#cameraTrack) return;

    const media = await navigator.mediaDevices.getUserMedia({ video: true });
    const [track] = media.getVideoTracks();
    // The bridge may have gone, or the camera been turned off again, while the browser asked.
    if (this.#peerConnection !== pc || !this.#cameraWanted || this.#cameraTrack) {
      track?.stop();
      return;
    }
    await sender.replaceTrack(track);
    this.#cameraTrack = track;
    // Fired by the browser only, never by our own stop().
    track.addEventListener('ended', () => this.#onCameraEnded(track), { once: true });
    this.#localStream?.addTrack(track);
    if (this.#localStream) {
      this.dispatchEvent(new CustomEvent('local-stream-ready', { detail: this.#localStream }));
    }
  }

  #onCameraEnded(track: MediaStreamTrack): void {
    if (this.#cameraTrack !== track) return;
    this.#cameraTrack = null;
    this.#cameraWanted = false;
    void this.#videoTransceivers[0]?.sender.replaceTrack(null).catch(() => undefined);
    this.#localStream?.removeTrack(track);
    if (this.#localStream) {
      this.dispatchEvent(new CustomEvent('local-stream-ready', { detail: this.#localStream }));
    }
    this.dispatchEvent(new CustomEvent('camera-ended'));
  }

  #reportError(error: unknown): void {
    this.dispatchEvent(
      new CustomEvent('error', {
        detail: { message: error instanceof Error ? error.message : String(error) },
      }),
    );
  }

  #teardownBridge(notifyServer: boolean): void {
    if (notifyServer && this.#peerConnection) {
      this.#socket.send({ type: 'stop' });
    }
    this.#peerConnection?.close();
    this.#peerConnection = null;
    this.#localStream?.getTracks().forEach((track) => track.stop());
    this.#localStream = null;
    this.#videoTransceivers = [];
    this.#cameraTrack = null;
    this.#pendingRemoteCandidates = [];
    this.#remoteDescriptionSet = false;
  }

  async #onMessage(message: RtcMessage): Promise<void> {
    switch (message.type) {
      case 'state':
        this.#greeted = true;
        this.#onState(toCallState(message.state));
        return;
      case 'calls':
        this.#onCalls(message.calls);
        return;
      case 'answer': {
        if (!this.#peerConnection) return;
        await this.#peerConnection.setRemoteDescription(message.answer);
        this.#remoteDescriptionSet = true;
        for (const candidate of this.#pendingRemoteCandidates) {
          await this.#peerConnection.addIceCandidate(candidate);
        }
        this.#pendingRemoteCandidates = [];
        this.#pendingBridge?.resolve();
        this.#pendingBridge = null;
        return;
      }
      case 'ice-candidate':
        if (this.#remoteDescriptionSet) {
          await this.#peerConnection?.addIceCandidate(message.candidate);
        } else {
          this.#pendingRemoteCandidates.push(message.candidate);
        }
        return;
      case 'error': {
        if (!this.#greeted) {
          this.#refusal = message.message;
          return;
        }
        if (LEG_TAKEN_MESSAGES.has(message.message)) {
          if (this.#callId) {
            this.#onTaken(message.message);
            return;
          }
          if (!this.#pendingBridge) this.#teardownBridge(false);
        }
        if (this.#pendingBridge) {
          const pending = this.#pendingBridge;
          this.#pendingBridge = null;
          this.#teardownBridge(false);
          pending.reject(new Error(message.message));
          return;
        }
        this.#refusalReported = true;
        this.dispatchEvent(new CustomEvent('error', { detail: { message: message.message } }));
        return;
      }
    }
  }

  #onCalls(calls: CallRecord[]): void {
    this.#calls = calls;
    for (const id of this.#announced) {
      if (!calls.some((call) => call.callId === id)) this.#announced.delete(id);
    }
    this.dispatchEvent(new CustomEvent('calls', { detail: calls }));
    // The first of the list is the main call: its `state` frame announces it, as it always
    // has — `state` first, `incoming-call` after. The list announces the calls on top of it.
    for (const call of calls.slice(1)) {
      if (call.state === 'inc-call') this.#announce({ id: call.callId, wid: call.wid, name: '' });
    }
  }

  /** Reports an incoming call once, however many frames show it ringing. */
  #announce(info: CallInfo): boolean {
    if (this.#announced.has(info.id)) return false;
    this.#announced.add(info.id);
    this.dispatchEvent(new CustomEvent('incoming-call', { detail: info }));
    return true;
  }

  #onState(state: CallState): void {
    const prev = this.#state;
    const prevKind = prev?.state;
    this.#state = state;
    this.dispatchEvent(new CustomEvent('state', { detail: state }));

    // The call this connection followed is over when no call is left, and also when another
    // call of the instance has taken its place as the main one.
    const replaced =
      isCallState(state.state) &&
      Boolean(prev?.info && state.info && prev.info.id !== state.info.id);
    if (prevKind && isCallState(prevKind) && (replaced || !isCallState(state.state))) {
      // The bridge belonged to the call that ended: a stop now would be read as one for the
      // call that took its place.
      this.#endCall(prev?.info?.id, state.reason, !replaced);
      if (!replaced) {
        this.#announced.clear();
        // A connection opened for one call has nothing more to carry.
        if (this.#callId) this.#socket.close();
        return;
      }
    }

    if (state.state === 'inc-call' && state.info && this.#announce(state.info)) {
      return;
    }

    // The socket came back and the call is still running on the server: the bridge died
    // with the old socket (see #onSocketDisconnect), so WebRTC is raised again from the
    // same side as the original dial/accept.
    if (
      this.#resumePending &&
      isCallState(state.state) &&
      !this.#peerConnection &&
      !this.#pendingBridge
    ) {
      this.#resumePending = false;
      void this.#resumeAudioBridge();
    }
  }

  #endCall(callId: string | undefined, cause: string | undefined, notifyServer: boolean): void {
    if (callId && !this.#ended.get(callId)) {
      this.#ended.delete(callId);
      this.#ended.set(callId, cause);
      if (this.#ended.size > ENDED_CALLS_KEPT) {
        this.#ended.delete(this.#ended.keys().next().value as string);
      }
    }
    this.#resumePending = false;
    const pending = this.#pendingBridge;
    this.#pendingBridge = null;
    this.#teardownBridge(notifyServer);
    pending?.reject(new CallEndedError(cause));
    this.dispatchEvent(
      new CustomEvent('end-call', {
        detail: { reason: 'call-ended', ...(cause && { cause }), ...(callId && { callId }) },
      }),
    );
  }

  async #resumeAudioBridge(): Promise<void> {
    try {
      // The same bridge as before the drop.
      await this.startBridge({ video: this.#cameraWanted, videoSlots: this.#videoSlots });
    } catch (error) {
      this.#reportError(error);
    }
  }

  #onTaken(message: string): void {
    if (this.#taken) return;
    this.#taken = true;
    this.#resumePending = false;
    this.#cameraWanted = false;
    const pending = this.#pendingBridge;
    this.#pendingBridge = null;
    this.#teardownBridge(false);
    this.#state = null;
    this.#socket.close();
    this.dispatchEvent(new CustomEvent('taken', { detail: { callId: this.#callId } }));
    pending?.reject(new Error(message));
  }

  #onSocketDisconnect(reason: string, code?: number, permanent?: boolean): void {
    if (code === LEG_TAKEN_CLOSE) {
      this.#onTaken(reason || 'call is taken by another operator');
      return;
    }
    const prevKind = this.#state?.state;
    const prevId = this.#state?.info?.id;
    const hadBridge = this.#peerConnection !== null;
    const refusal = this.#refusal;
    this.#refusal = undefined;
    this.#greeted = false;
    // The list is sent anew on reconnect, and a call still ringing then is reported again.
    this.#calls = [];
    this.#announced.clear();
    if (this.#callId && code === CALL_NOT_FOUND_CLOSE) {
      this.#state = null;
      this.#endCall(this.#callId, this.#ended.get(this.#callId) ?? 'gone', false);
      this.#refusalReported = false;
      this.dispatchEvent(new CustomEvent('disconnect', { detail: { reason, code, permanent } }));
      return;
    }
    if (this.#pendingBridge) {
      // An unfinished offer/answer over a dead socket will never be answered.
      const pending = this.#pendingBridge;
      this.#pendingBridge = null;
      pending.reject(
        new Error(refusal ?? (permanent ? reason : 'Socket disconnected during negotiation')),
      );
    }
    this.#teardownBridge(false);
    if (prevKind && isCallState(prevKind)) {
      // The bridge does not outlive the socket, so it is closed locally. If it really was
      // up, wait for the reconnect and re-establish it instead of calling the call over.
      this.#resumePending = hadBridge;
      // Waiting for a reconnect only makes sense if one is coming; after a refusal it is not.
      if (permanent) {
        this.#resumePending = false;
      }
      if (!this.#resumePending) {
        this.#state = null;
        this.dispatchEvent(
          new CustomEvent('end-call', {
            detail: { reason: 'connection-lost', ...(prevId && { callId: prevId }) },
          }),
        );
      }
    } else {
      this.#state = null;
    }

    if ((permanent || refusal) && !this.#refusalReported) {
      // The reason for a refusal arrives as an error frame, but the socket may close before
      // that frame lands: then the close code carries it, or the listener would be left with
      // a silent drop.
      this.dispatchEvent(new CustomEvent('error', { detail: { message: refusal ?? reason } }));
    }
    this.#refusalReported = false;

    this.dispatchEvent(new CustomEvent('disconnect', { detail: { reason, code, permanent } }));
  }
}
