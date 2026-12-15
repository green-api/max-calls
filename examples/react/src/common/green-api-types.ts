export interface RequestParams {
  idInstance: string;
  apiTokenInstance: string;
  apiUrl: string;
}

export interface GetStateInstanceResponse {
  stateInstance: StateInstanceEnum;
}

export enum StateInstanceEnum {
  Authorized = 'authorized',
  NotAuthorized = 'notAuthorized',
  Blocked = 'blocked',
  SleepMode = 'sleepMode',
  Starting = 'starting',
  YellowCard = 'yellowCard',
  PendingCode = 'pendingCode',
  Suspended = 'suspended',
}

/**
 * A contact as getContacts answers it.
 *
 * The chat id comes as `chatId` and the phone number as `phoneNumber`, a number; `id` and
 * `phone` are the same two fields under their other names, and either pair is accepted.
 */
export interface ContactResponse {
  chatId?: string;
  id?: string;
  name?: string;
  contactName?: string;
  type: 'user' | 'group';
  /** `79001234567` when the number is known; absent, empty or 0 when it is not. */
  phoneNumber?: number | string;
  phone?: number | string;
}

export type GetContactsResponse = ContactResponse[];

/** A contact as the application keeps it: see `toContacts`. */
export interface Contact {
  /** The chat id — every contact has one. */
  id: string;
  name?: string;
  contactName?: string;
  type: 'user' | 'group';
  /**
   * The same peer's phone number, digits only, when it is known: `79001234567`.
   *
   * Empty for many contacts — the id above is the chat id, which every contact has, and the
   * number is known only for some of them.
   */
  phone?: string;
}

export interface GetAccountSettingsResponse {
  avatar: string;
  phone: string;
  stateInstance: StateInstanceEnum;
  /** The chat id of the account itself. */
  chatId: string;
}

/** What getAvatar answers. `urlAvatar` is empty when the peer has none or hides it. */
export interface GetAvatarResponse {
  urlAvatar: string;
  available: boolean;
  reason?: string;
}
