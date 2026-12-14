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
}

export interface Contact {
  id: string;
  name: string;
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

export type GetContactsResponse = Contact[];

export interface CallRequestParams {
  idInstance: string;
  apiTokenInstance: string;
  phoneNumber: number;
}

export type CallResponse = {
  existsWhatsapp: boolean;
};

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
