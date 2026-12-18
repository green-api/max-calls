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
};

/** A short readable phrase for the reason a call ended: `hungup` -> `hung up`. Empty without a reason. */
export function describeCallEnd(cause?: string): string {
  const word = (cause ?? '').trim();

  if (!word) {
    return '';
  }

  const key = word.toLowerCase();

  // Whatever it was that could not be reached, a person is told one thing.
  if (key.endsWith('connect_failed')) {
    return 'could not connect';
  }

  return CALL_END_TEXT[key] ?? key.replace(/_/g, ' ');
}

export class CallEndedError extends Error {
  public readonly cause?: string;

  public constructor(cause?: string) {
    const why = describeCallEnd(cause);

    super(why ? `Call ended: ${why}` : 'Call ended');
    this.name = 'CallEndedError';
    this.cause = cause;
  }
}
