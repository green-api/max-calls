export type CallStateKind = 'idle' | 'inc-call' | 'out-call' | 'on-call';

export interface CallInfo {
  id: string;
  /** The chat id of the peer: `12345678`, or `-123456789012345` for a call in a group chat. */
  wid: string;
  name: string;
}

export type CallLeg = 'none' | 'assistant' | 'operator';

export type CallDirection = 'incoming' | 'outgoing';

/** One of the calls the instance has right now. */
export interface CallRecord {
  callId: string;
  state: Exclude<CallStateKind, 'idle'>;
  direction: CallDirection;
  /** The chat id of the peer; the chat itself for a call in a group chat. */
  wid: string;
  /** The peer's phone number, when it is known. */
  phone?: string;
  leg: CallLeg;
  /** Unix seconds. */
  startedAt: number;
  /** Unix seconds; absent until the call is answered. */
  answeredAt?: number;
  video?: boolean;
  videoOrientation?: number;
  videoRequested?: boolean;
}

export interface CallState {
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
  /** Counterclockwise quarter turns (0..3) that put the peer's video upright. */
  videoOrientation?: number;
  /**
   * A peer has turned its camera on while this side takes no video. `acceptVideo` starts
   * taking it; the flag goes away once it does.
   */
  videoRequested?: boolean;
}

export interface InstanceCallsState extends CallState {
  calls?: CallRecord[];
}

export interface DialOptions {
  /** Start the call with the camera on. Needs video calls in the instance's plan. */
  video?: boolean;
}

export interface BridgeOptions {
  /** Turn the camera on as soon as the bridge is up. */
  video?: boolean;
  /** The same as `video`. */
  camera?: boolean;
  force?: boolean;
  /** How many cameras of other participants to take at once in a group call. One by default. */
  videoSlots?: number;
}

export interface GreenApiVoipClientOptions {
  idInstance: string;
  apiTokenInstance: string;
  apiUrl: string;
}
