/**
 * Text written and never sent (R37). It may stay in its box, but an old one
 * says when it was written, is easy to clear, and does not go out on a stray
 * Enter. One rule for every box: the home chat, a session's box, the project
 * card's box and the AI tool's own input line in the terminal. Pure.
 */
import { formatViewerDateTime } from "@/lib/dates";

/** A draft older than this is not sent on the first press. */
export const OLD_DRAFT_MS = 12 * 60 * 60_000;

/** A draft with no recorded time was kept before times were: it is old. */
export function isOldDraft(writtenAt: number | null, now: number): boolean {
  return writtenAt === null || now - writtenAt > OLD_DRAFT_MS;
}

export function oldDraftWords(writtenAt: number | null, asked: boolean): string {
  const from = writtenAt
    ? `Draft from ${formatViewerDateTime(new Date(writtenAt))}, not sent.`
    : "An older draft, not sent.";
  return asked ? `${from} Press send again to send it.` : from;
}

/** One row of the terminal: its words, and whether they are drawn faint, as
 *  an AI tool draws the example in its empty input line. */
export type ScreenRow = { text: string; faint: boolean };

const INPUT_LINE = /^[\s│|]*[›❯>]\s+(\S.*?)[\s│|]*$/;

/** What stands unsent in the AI tool's input line, or null: an empty line, an
 *  example, and a list of answers ("❯ 1. Yes") are not somebody's words. */
export function unsentLine(rows: readonly ScreenRow[]): string | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const words = INPUT_LINE.exec(rows[i]!.text)?.[1];
    if (!words) continue;
    return rows[i]!.faint || /^\d+[.)]\s/.test(words) ? null : words;
  }
  return null;
}
