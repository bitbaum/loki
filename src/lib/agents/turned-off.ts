/**
 * Why an AI tool is off (R75, R105): this account has not turned it on, turned
 * it off, or somebody parked its program on the machine under another name
 * (`gemini.disabled-2026-12-01-ask-G`). The name says when, and what to do.
 */
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** What follows `<bin>.disabled` in the parked file's name, safe to show. */
export function parkedNote(fileName: string): string {
  const rest = /\.disabled[-_.]?(.*)$/.exec(fileName)?.[1] ?? "";
  return rest.replace(/[^\p{L}\p{N}._-]/gu, "").slice(0, 60);
}

export function parkedWords(note: string | null | undefined): string {
  const date = /^(\d{4})-(\d{2})-(\d{2})[-_.]?/.exec(note ?? "");
  const month = date ? MONTHS[Number(date[2]) - 1] : undefined;
  const left = (note ?? "").slice(month ? date![0].length : 0).replace(/[-_]+/g, " ");
  const when = month ? ` on ${Number(date![3])} ${month} ${date![1]}` : "";
  return `Turned off on this machine${when}${left.trim() ? `: ${left.trim()}` : ""}.`;
}

/** `startsOff`: a tool nobody gets until they choose it (Grok, Cursor). */
export const accountOffWords = (startsOff: boolean): string =>
  startsOff ? "Off until you turn it on." : "You turned it off on Compute.";
