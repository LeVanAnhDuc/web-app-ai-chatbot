const MESSAGE_ID_MAX = 128;
const NUL = '\u0000';

/**
 * Whether `value` can be the id of a stored message. Ids come from the client, so
 * they are checked before they reach Postgres, which refuses NUL and lone
 * surrogates with an error that would surface as a 500.
 */
export function isMessageId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MESSAGE_ID_MAX &&
    !value.includes(NUL) &&
    value.isWellFormed()
  );
}
