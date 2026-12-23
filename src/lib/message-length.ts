/** The longest message a session takes in one go; every send route's limit. */
export const MESSAGE_MAX_CHARS = 4000;

const count = (n: number) => n.toLocaleString("en-US");

/** Said instead of cutting a message or refusing it without a reason. */
export function tooLongMessage(length: number | null, max: number = MESSAGE_MAX_CHARS): string {
  return length === null
    ? `That is too long: the limit is ${count(max)} characters. Nothing was sent.`
    : `That is ${count(length)} characters and the limit is ${count(max)}. Nothing was sent: shorten it, or send it in parts.`;
}
