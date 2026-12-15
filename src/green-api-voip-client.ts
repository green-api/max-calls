import { CallsConnection } from './calls-connection';
import { GreenApiRestClient } from './rest-client';
import { CallState, DialOptions, GreenApiVoipClientOptions } from './types';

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

  public constructor(options: GreenApiVoipClientOptions) {
    this.#rest = new GreenApiRestClient(options);
  }

  public getCallState(): Promise<CallState> {
    return this.#rest.get('callsState');
  }

  public getIceServers(): Promise<RTCIceServer[]> {
    return this.#rest.get('callsGetIceServers');
  }

  /**
   * Starts a call to a chat: `12345678`, a group chat `-123456789012345`, or a phone number
   * written as `79991234567@c.us` (see `phoneToChatId`). The chatId is sent as it is.
   * With `video` the call starts with the camera on.
   */
  public async dial(chatId: string, options: DialOptions = {}): Promise<void> {
    await this.#rest.post(
      'callsDial',
      options.video ? { chatId: chatId.trim(), video: true } : { chatId: chatId.trim() },
    );
  }

  /** Tells the call that our camera is on. The picture itself comes from `startCamera`. */
  public async startVideo(): Promise<void> {
    await this.#rest.post('callsVideo', { action: 'start' });
  }

  /** Starts taking the video of the peers without turning our own camera on. */
  public async acceptVideo(): Promise<void> {
    await this.#rest.post('callsVideo', { action: 'accept' });
  }

  /** Tells the call that our camera is off. The peers' video keeps coming. */
  public async stopVideo(): Promise<void> {
    await this.#rest.post('callsVideo', { action: 'stop' });
  }

  public async accept(): Promise<void> {
    await this.#rest.post('callsAccept');
  }

  public async reject(): Promise<void> {
    await this.#rest.post('callsReject');
  }

  public async hangUp(): Promise<void> {
    await this.#rest.post('callsHangUp');
  }

  public connectCalls(): CallsConnection {
    return new CallsConnection(this.#rest);
  }
}
