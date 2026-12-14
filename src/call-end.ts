/**
 * The server's words for why a call ended, as a person reads them.
 *
 * The words come verbatim in `CallState.reason` and in the `cause` of `end-call`. The list is
 * open-ended, so a word that is not here is shown as it came, in lower case.
 */
const CALL_END_TEXT: Readonly<Record<string, string>> = {
  hungup: 'hung up',
  rejected: 'declined',
  canceled: 'cancelled',
  missed: 'no answer',
  busy: 'busy',
  stale: 'connection to the call lost',
  gone: 'the call no longer exists',
  video_not_in_tariff: 'video calls are not in the plan',
  ws2_connect_failed: 'could not connect',
};

/** A short readable phrase for the reason a call ended: `HUNGUP` -> `hung up`. Empty without a reason. */
export function describeCallEnd(cause?: string): string {
  const word = (cause ?? '').trim();

  if (!word) {
    return '';
  }

  return CALL_END_TEXT[word.toLowerCase()] ?? word.toLowerCase().replace(/_/g, ' ');
}
