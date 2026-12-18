export declare interface BridgeOptions {
    /**
     * Negotiate video along with the audio. Nothing is captured yet: the camera stays off until
     * `startCamera`, and the peers' video is shown once the call takes it. A bridge raised
     * without it carries audio only, and video needs the bridge raised again.
     */
    video?: boolean;
    /** Turn the camera on as soon as the bridge is up. Implies `video`. */
    camera?: boolean;
    /** How many cameras of other participants to take at once in a group call. One by default. */
    videoSlots?: number;
}

export declare class CallEndedError extends Error {
    readonly cause?: string;
    constructor(cause?: string);
}

export declare interface CallInfo {
    id: string;
    /** The chat id of the peer: `12345678`, or `-123456789012345` for a call in a group chat. */
    wid: string;
    name: string;
}

/** One of the calls the instance has right now. */
export declare interface CallRecord {
    callId: string;
    state: Exclude<CallStateKind, 'idle'>;
    direction: 'incoming' | 'outgoing';
    /** The chat id of the peer; the chat itself for a call in a group chat. */
    wid: string;
    /** The peer's phone number, when it is known. */
    phone?: string;
    /** Unix seconds. */
    startedAt: number;
    /** Unix seconds; absent until the call is answered. */
    answeredAt?: number;
    video?: boolean;
    videoOrientation?: number;
    videoRequested?: boolean;
}

export declare interface CallsConnection extends EventTarget {
    addEventListener<K extends keyof CallsConnectionEventMap>(type: K, listener: (this: CallsConnection, ev: CallsConnectionEventMap[K]) => void, options?: boolean | AddEventListenerOptions): void;
    addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
    removeEventListener<K extends keyof CallsConnectionEventMap>(type: K, listener: (this: CallsConnection, ev: CallsConnectionEventMap[K]) => void, options?: boolean | EventListenerOptions): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void;
}

export declare class CallsConnection extends EventTarget {
    #private;
    constructor(rest: GreenApiRestClient, callId?: string, ended?: Map<string, string | undefined>);
    get state(): CallState | null;
    /** The call this connection was opened for; `undefined` when it follows the main call. */
    get callId(): string | undefined;
    /** Every call of the instance as the last `calls` event listed them. */
    get calls(): CallRecord[];
    /** Whether a WebRTC bridge is up right now (not merely an active call on the server). */
    get hasAudioBridge(): boolean;
    /** Whether the bridge that is up was raised with video. */
    get hasVideoBridge(): boolean;
    /** Whether our camera is being sent right now. */
    get cameraOn(): boolean;
    /** The audio bridge alone. The same as `startBridge()` without options. */
    startAudioBridge(): Promise<void>;
    /**
     * Raises the WebRTC bridge of the call: audio, and video when asked for (see
     * `BridgeOptions`). Resolves once the server has answered.
     */
    startBridge(options?: BridgeOptions): Promise<void>;
    stopAudioBridge(): Promise<void>;
    /**
     * Turns the camera on and sends it into the call. Needs a bridge raised with video. The
     * call itself is told separately, with `GreenApiVoipClient.startVideo`.
     */
    startCamera(): Promise<void>;
    /** Turns the camera off. The call is told separately, with `GreenApiVoipClient.stopVideo`. */
    stopCamera(): Promise<void>;
    close(): void;
}

export declare interface CallsConnectionEventMap {
    connect: CustomEvent<undefined>;
    /**
     * `permanent` means the server refused rather than the link dropping: calls are not in
     * the instance's plan, or they are switched off. There will be no reconnect, and this
     * connection can no longer place calls — make a new one.
     */
    disconnect: CustomEvent<{
        reason: string;
        code?: number;
        permanent?: boolean;
    }>;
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
     * What the call sends us, as one stream: the audio, and with a video bridge the picture of
     * the first video slot. Fired once per track that joins the stream.
     */
    'remote-stream-ready': CustomEvent<MediaStream>;
    /**
     * One video slot of the bridge, each in a stream of its own. A call with one peer has
     * slot 0 only; a group call fills as many slots as `videoSlots` asked for.
     */
    'remote-video-ready': CustomEvent<{
        slot: number;
        stream: MediaStream;
    }>;
    /**
     * The camera stopped on its own: unplugged, taken by another application, cut off by the
     * browser. The picture is no longer sent, but the call still believes the camera is on:
     * tell it with `GreenApiVoipClient.stopVideo`, or start the camera again.
     */
    'camera-ended': CustomEvent<undefined>;
    error: CustomEvent<{
        message: string;
    }>;
}

export declare interface CallState {
    state: CallStateKind;
    info?: CallInfo;
    /**
     * Every call of the instance, the earliest first. `getCallState` fills it; on a connection
     * the list comes with the `calls` event instead.
     */
    calls?: CallRecord[];
    /**
     * Why the call ended. Present only on the frame that moves the call to `idle`, and
     * only when the server named a reason. The server's own word, verbatim: `hungup`,
     * `rejected`, `canceled`, `missed`, `busy`… The vocabulary is open-ended, so show a word
     * you do not recognise as it came; `describeCallEnd` turns the word into a short readable
     * phrase.
     */
    reason?: string;
    /** This side of the call takes video: the peers' cameras can be shown. */
    video?: boolean;
    /** How the picture is turned, in degrees, when the server tells it. */
    videoOrientation?: number;
    /**
     * A peer has turned its camera on while this side takes no video. `acceptVideo` starts
     * taking it; the flag goes away once it does.
     */
    videoRequested?: boolean;
}

export declare type CallStateKind = 'idle' | 'inc-call' | 'out-call' | 'on-call';

/** A short readable phrase for the reason a call ended: `hungup` -> `hung up`. Empty without a reason. */
export declare function describeCallEnd(cause?: string): string;

export declare interface DialOptions {
    /** Start the call with the camera on. Needs video calls in the instance's plan. */
    video?: boolean;
}

declare class GreenApiRestClient {
    #private;
    constructor(options: {
        idInstance: string;
        apiTokenInstance: string;
        apiUrl: string;
    });
    buildUrl(method: string): string;
    buildWsUrl(method: string, query?: string): string;
    get<T>(method: string): Promise<T>;
    post<T = void>(method: string, body?: unknown): Promise<T>;
}

export declare class GreenApiVoipClient {
    #private;
    constructor(options: GreenApiVoipClientOptions);
    getCallState(): Promise<CallState>;
    getIceServers(): Promise<RTCIceServer[]>;
    /**
     * Starts a call to a chat: `12345678`, a group chat `-123456789012345`, or a phone number
     * written as `79991234567@c.us` (see `phoneToChatId`). The chatId is sent as it is.
     * With `video` the call starts with the camera on. Resolves with the `callId` of the new
     * call. An instance allowed several calls at once can dial again while a call is running.
     */
    dial(chatId: string, options?: DialOptions): Promise<string>;
    /** Tells the call that our camera is on. The picture itself comes from `startCamera`. */
    startVideo(callId?: string): Promise<void>;
    /** Starts taking the video of the peers without turning our own camera on. */
    acceptVideo(callId?: string): Promise<void>;
    /** Tells the call that our camera is off. The peers' video keeps coming. */
    stopVideo(callId?: string): Promise<void>;
    accept(callId?: string): Promise<void>;
    reject(callId?: string): Promise<void>;
    hangUp(callId?: string): Promise<void>;
    /**
     * Opens the connection of the calls. Without a `callId` it follows the main call of the
     * instance and reports every call: `incoming-call` for each new incoming one, `calls` with
     * the whole list. With a `callId` it carries that one call — its state and its bridge — and
     * closes itself when the call ends: one such connection per call run at the same time.
     */
    connectCalls(callId?: string): CallsConnection;
}

export declare interface GreenApiVoipClientOptions {
    idInstance: string;
    apiTokenInstance: string;
    apiUrl: string;
}

/**
 * A phone number as the `chatId` MAX takes for it: `79991234567@c.us`.
 *
 * MAX addresses a peer by chat id — `12345678`, or `-123456789012345` for a group chat — and a
 * chatId goes to the server exactly as given. A phone number is the same field with `@c.us`
 * at the end; without it the digits would be read as a chat id.
 */
export declare function phoneToChatId(phone: string): string;

export { }


declare global {
    var __WA_LOG_DEBUG: boolean | undefined;
}
