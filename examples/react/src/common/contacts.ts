import { Contact, ContactResponse, GetContactsResponse } from './green-api-types';

/** Digits of a phone number that came as a number or as text; nothing for an unknown one. */
const phoneDigits = (value: number | string | undefined): string | undefined => {
  const digits = value ? String(value).replace(/\D/g, '') : '';

  // An unknown number comes as 0 as often as it is left out.
  return digits && digits !== '0' ? digits : undefined;
};

const toContact = (raw: ContactResponse): Contact | undefined => {
  const id = String(raw.chatId ?? raw.id ?? '').trim();

  if (!id) {
    return undefined;
  }

  return {
    id,
    name: raw.name || undefined,
    contactName: raw.contactName || undefined,
    type: raw.type,
    phone: phoneDigits(raw.phoneNumber ?? raw.phone),
  };
};

/**
 * The contact list as the application keeps it.
 *
 * This is the one place that reads the answer of getContacts, so the rest of the code deals
 * with one shape: a chat id that is always there and a phone number that is digits or absent.
 * An entry without a chat id cannot be shown or called and is left out.
 */
export const toContacts = (response: GetContactsResponse): Contact[] =>
  (Array.isArray(response) ? response : [])
    .map(toContact)
    .filter((contact): contact is Contact => contact !== undefined);
