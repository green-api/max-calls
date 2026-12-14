export type CallStateKind = 'idle' | 'inc-call' | 'out-call' | 'on-call';

export interface CallInfo {
  id: string;
  /** The chat id of the peer: `12345678`, or `-123456789012345` for a call in a group chat. */
  wid: string;
  name: string;
}

export interface CallState {
  state: CallStateKind;
  info?: CallInfo;
  /**
   * Why the call ended. Present only on the frame that moves the call to `idle`, and
   * only when the server named a reason. The server's own word, verbatim: `HUNGUP`,
   * `REJECTED`, `CANCELED`, `MISSED`, `BUSY`, `stale` (the call went silent and was dropped),
   * `gone`, `video_not_in_tariff`… The vocabulary is open-ended, so show a word you do not
   * recognise as it came; `describeCallEnd` turns the word into a short readable phrase.
   */
  reason?: string;
}

export interface GreenApiVoipClientOptions {
  idInstance: string;
  apiTokenInstance: string;
  apiUrl: string;
}
