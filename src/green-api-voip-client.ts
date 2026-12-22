import { CallsConnection } from './calls-connection';
import { CallsWatcher } from './calls-watcher';
import { GreenApiRestClient } from './rest-client';
import { CallRecord, DialOptions, GreenApiVoipClientOptions, InstanceCallsState } from './types';

/**
 * The call a command is for. Without a `callId` the command goes to the main call of the
 * instance — the earliest of those it has; with one call at a time that is the only call.
 */
function forCall(callId?: string): { callId: string } | undefined {
  return callId ? { callId } : undefined;
}

/**
 * A phone number as the `chatId` MAX takes for it: `79991234567@c.us`.
 *
 * MAX addresses a peer by chat id — `12345678`, or `-123456789012345` for a group chat — and a
 * chatId goes to the server exactly as given. A phone number is the same field with `@c.us`
 * at the end; without it the digits would be read as a chat id.
 */
export function phoneToChatId(phone: string): string {
  return `${phone.replace(/\D/g, '')}@c.us`;
}

export class GreenApiVoipClient {
  readonly #rest: GreenApiRestClient;
  readonly #ended = new Map<string, string | undefined>();

  public constructor(options: GreenApiVoipClientOptions) {
    this.#rest = new GreenApiRestClient(options);
  }

  public getCallState(): Promise<InstanceCallsState> {
    return this.#rest.get('callsState');
  }

  public async listCalls(): Promise<CallRecord[]> {
    const state = await this.getCallState();

    return state.calls ?? [];
  }

  public getIceServers(): Promise<RTCIceServer[]> {
    return this.#rest.get('callsGetIceServers');
  }

  /**
   * Starts a call to a chat: `12345678`, a group chat `-123456789012345`, or a phone number
   * written as `79991234567@c.us` (see `phoneToChatId`). The chatId is sent as it is.
   * With `video` the call starts with the camera on. Resolves with the `callId` of the new
   * call. An instance allowed several calls at once can dial again while a call is running.
   */
  public async dial(chatId: string, options: DialOptions = {}): Promise<string> {
    const { callId } = await this.#rest.post<{ callId: string }>(
      'callsDial',
      options.video ? { chatId: chatId.trim(), video: true } : { chatId: chatId.trim() },
    );
    return callId;
  }

  /** Tells the call that our camera is on. The picture itself comes from `setCamera`. */
  public async startVideo(callId?: string): Promise<void> {
    await this.#rest.post('callsVideo', { action: 'start', ...forCall(callId) });
  }

  /** Starts taking the video of the peers without turning our own camera on. */
  public async acceptVideo(callId?: string): Promise<void> {
    await this.#rest.post('callsVideo', { action: 'accept', ...forCall(callId) });
  }

  /** Tells the call that our camera is off. The peers' video keeps coming. */
  public async stopVideo(callId?: string): Promise<void> {
    await this.#rest.post('callsVideo', { action: 'stop', ...forCall(callId) });
  }

  public async accept(callId?: string): Promise<void> {
    await this.#rest.post('callsAccept', forCall(callId));
  }

  public async reject(callId?: string): Promise<void> {
    await this.#rest.post('callsReject', forCall(callId));
  }

  public async hangUp(callId?: string): Promise<void> {
    await this.#rest.post('callsHangUp', forCall(callId));
  }

  /**
   * Opens the connection of the calls. Without a `callId` it follows the main call of the
   * instance and reports every call: `incoming-call` for each new incoming one, `calls` with
   * the whole list. With a `callId` it carries that one call — its state and its bridge — and
   * closes itself when the call ends: one such connection per call run at the same time.
   */
  public connectCalls(target?: string | { callId?: string }): CallsConnection {
    const callId = typeof target === 'string' ? target : target?.callId;

    return new CallsConnection(this.#rest, callId, this.#ended);
  }

  public watchCalls(options: { intervalMs?: number } = {}): CallsWatcher {
    return new CallsWatcher(() => this.listCalls(), options.intervalMs ?? 1000);
  }
}
