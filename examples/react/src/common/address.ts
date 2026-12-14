import { CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js';

import { countryByCallingCode, countryByCode } from './countries';

/**
 * A chat id is how MAX itself addresses a peer.
 *
 * It is the id of the chat — `12345678`, or `-123456789012345` for a group chat — so there is
 * no country behind it and nothing to format: the digits, with the sign, are the whole
 * address. It takes the place a country would occupy, because the two are alternatives — an
 * address is a chat id or a phone number.
 */
export const CHAT_ID = 'CHAT_ID' as const;

/** How a peer is addressed: by a country's numbering plan, or by chat id. */
export type Addressing = CountryCode | typeof CHAT_ID;

/** Where the dialler starts before the instance's own number is known. */
export const DEFAULT_COUNTRY: CountryCode = 'US';

/** What marks a chatId as a phone number: `79001234567@c.us`. Without it the digits are a chat id. */
const PHONE_DOMAIN = '@c.us';

export interface Address {
  /** Undefined when the digits match no numbering plan we know. */
  addressing?: Addressing;
  /** National digits for a phone number, the whole address for a chat id. */
  digits: string;
  isChatId: boolean;
}

/** Whether the chatId names a phone number rather than a chat. */
export const isPhoneAddress = (chatId: string): boolean =>
  chatId.trim().toLowerCase().endsWith(PHONE_DOMAIN);

/** A chat id as typed, reduced to what it may hold: digits, and a minus in front for a group chat. */
export const cleanChatId = (value: string): string => {
  const trimmed = value.trim();

  return `${trimmed.startsWith('-') ? '-' : ''}${trimmed.split('@')[0].replace(/\D/g, '')}`;
};

/** A phone number as the chatId the API takes for it. */
export const phoneAddress = (phone: string): string => `${phone.replace(/\D/g, '')}${PHONE_DOMAIN}`;

/**
 * Splits international digits at the longest leading sequence that is a dial code.
 *
 * The fallback for numbers the phone library declines to attribute — a country's unassigned
 * ranges, `+1 555` among them. Longest first, so `230` is not read as `2`.
 */
const splitByCallingCode = (digits: string): { callingCode?: string; national: string } => {
  for (let length = 3; length >= 1; length--) {
    const callingCode = digits.slice(0, length);

    if (digits.length > length && countryByCallingCode(callingCode)) {
      return { callingCode, national: digits.slice(length) };
    }
  }

  return { national: digits };
};

/** Reads a chatId as an address: a chat `12345678`, a group chat `-123456789012345`, a phone `79001234567@c.us`. */
export const parseAddress = (chatId: string): Address => {
  // Keyed on the suffix rather than on the digits, because a chat id's digits can parse as a
  // perfectly plausible phone number.
  if (!isPhoneAddress(chatId)) {
    return { addressing: CHAT_ID, digits: cleanChatId(chatId), isChatId: true };
  }

  const digits = chatId.split('@')[0].replace(/\D/g, '');
  const parsed = parsePhoneNumberFromString(`+${digits}`);

  if (parsed?.country) {
    return { addressing: parsed.country, digits: parsed.nationalNumber, isChatId: false };
  }

  const fallback = splitByCallingCode(digits);

  return {
    addressing: fallback.callingCode ? countryByCallingCode(fallback.callingCode)?.code : undefined,
    digits: fallback.national,
    isChatId: false,
  };
};

/** The address as a person reads it: a number spaced by its country, a chat id as it is. */
export const formatAddress = (chatId: string): string => {
  if (!isPhoneAddress(chatId)) {
    const id = cleanChatId(chatId);

    return id.startsWith('-') ? `Group chat ${id}` : `Chat ${id}`;
  }

  const digits = chatId.split('@')[0].replace(/\D/g, '');

  return parsePhoneNumberFromString(`+${digits}`)?.formatInternational() ?? `+${digits}`;
};

/**
 * Which of a contact's two addresses to use, given the kind currently being dialled.
 *
 * Every contact has a chat id and only some have a known number, so dialling by country
 * falls back to the chat id rather than leaving the row undialable: what the dialler then
 * shows is a chat id, which is also what it dials.
 */
export const pickAddress = (
  contact: { id: string; phone?: string },
  addressing: Addressing
): string => (addressing !== CHAT_ID && contact.phone ? phoneAddress(contact.phone) : contact.id);

/**
 * The address as the API takes it: a chat id as it is, a phone number with `@c.us`.
 *
 * The number is resolved against the chosen country rather than glued to its dial code,
 * because what people type is not always the national part: a trunk prefix (`8` in Russia,
 * `0` in the UK) or a pasted country code would otherwise survive into the dialled address
 * and reach a different number than the one the field was showing.
 */
export const toDialTarget = (addressing: Addressing, digits: string): string => {
  if (addressing === CHAT_ID) {
    return cleanChatId(digits);
  }

  const parsed = parsePhoneNumberFromString(digits, addressing);

  return phoneAddress(
    parsed
      ? parsed.number
      : `${countryByCode(addressing)?.callingCode ?? ''}${digits.replace(/\D/g, '')}`
  );
};
