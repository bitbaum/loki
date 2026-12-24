/**
 * Context cut to a budget at the end of a line, and saying that it was cut.
 * A plain slice ended in the middle of a sentence, so half a fact read as a
 * whole one and nobody could tell that the rest was missing.
 */
const CUT_NOTE = "(More project context was left out here for length.)";

export function cutAtLine(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max - CUT_NOTE.length - 1);
  const end = room.lastIndexOf("\n");
  return `${end > 0 ? room.slice(0, end) : room}\n${CUT_NOTE}`;
}
