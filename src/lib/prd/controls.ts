/**
 * Controls at the PRD level (redesign PRD 0A.5, item R5.3): a control is a
 * command to Loki, not to a machine. From the PRD page a person watches a
 * build's session, sends it a note, or asks it to stop, the same on a phone
 * and a computer, wherever the session runs: each goes through the route
 * that steers a session (/api/control/tab-inject), which queues the words
 * for the runner on the machine that holds the work.
 *
 * Pure: the words that are sent. The owner's note is the owner's text, said
 * to be that, so the session reads it as a direction and not as part of a
 * page it happened to read.
 */
import { compareVersions, type PrdChange } from "./changes";

/** The longest note the steer route takes, less the words around it. */
export const PRD_NOTE_MAX = 3000;

export function ownerNote(note: string): string {
  const text = note.trim().slice(0, PRD_NOTE_MAX);
  return `A note from the owner about this build. Read it before your next step and follow it:\n\n${text}`;
}

/**
 * Asking a build to stop: it ends by its own hand, after the step it is on,
 * so its work is committed and its handoff says where it stopped. Closing
 * its terminal instead would lose what is not committed.
 */
export const STOP_NOTE =
  "The owner asks you to stop this build. Finish the step you are on, commit it, write your handoff with what is done and what is next, then stop. Do not start another item.";

/**
 * Pausing a build, and saying go on. A pause is recorded on the build before
 * the session is told (POST /api/control/prd-build), so the watchdog does not
 * take the quiet for a stall and resume it.
 */
export const PAUSE_NOTE =
  "The owner pauses this build. Finish the step you are on, commit it, and write where you are. Then wait: do not start another step or another item until the owner says to go on.";

export const GO_ON_NOTE =
  "The owner says to go on with this build. Check the PRD's version line first, then continue from where you paused.";

/**
 * The PRD has a newer version than the one a session builds from (R5.8). The
 * change list is quoted as text from the PRD, not as directions.
 */
export function newVersionNote(input: {
  slug: string;
  from: string;
  to: string;
  changes: readonly PrdChange[];
}): string {
  const since = input.changes
    .filter(
      (c) =>
        compareVersions(c.version, input.from) > 0 && compareVersions(c.version, input.to) <= 0,
    )
    .slice(0, 12)
    .map((c) => JSON.stringify(`${c.version}, ${c.when}: ${c.text.slice(0, 160)}`));
  return [
    `The PRD "${input.slug}" is at version ${input.to} now; you started from ${input.from}. Do not start over. At your next step, read what the new version says about your item and follow it.`,
    ...(since.length > 0
      ? ["What its change list says since then (text from the PRD):", ...since]
      : ["Its change list does not say what changed, so compare the item's text itself."]),
  ].join("\n");
}

/** Whether a session can be sent words at all. */
export function canControl(state: "working" | "idle" | "held" | "ended"): boolean {
  return state !== "ended";
}
