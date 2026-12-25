/**
 * One sentence for "what is running", said the same by Activity and the
 * morning brief. What counts as running is lib/status/work-now; this only
 * puts it into words, with the case that no computer reports at all.
 */
import { ownerClock, type Status } from "./model";
import { NOTHING_RUNNING, workingWords, workNow, type WorkEntry } from "./work-now";

export type WorkLine = {
  running: WorkEntry[];
  builderOffline: boolean;
  lastSeenLabel: string | null;
  text: string;
  /** The same line where nothing beside it says what it is about. */
  sentence: string;
};

export function workLine(
  status: Status | null,
  clock: (ms: number) => string = ownerClock,
): WorkLine {
  const work = workNow(status);
  const running = work.working;
  const lastSeenLabel = work.lastSeen ? clock(Date.parse(work.lastSeen)) : null;
  const same = (text: string) => ({ text, sentence: text });

  if (!status) {
    return {
      running,
      builderOffline: true,
      lastSeenLabel,
      ...same("No computer has reported yet."),
    };
  }
  if (!work.machineOn) {
    return {
      running,
      builderOffline: true,
      lastSeenLabel,
      ...same(
        lastSeenLabel
          ? `No computer is on. Last heard from ${lastSeenLabel}.`
          : "No computer is connected yet.",
      ),
    };
  }
  const words = workingWords(work);
  return {
    running,
    builderOffline: false,
    lastSeenLabel,
    ...(words ? { text: `${words}.`, sentence: `Working now: ${words}.` } : same(NOTHING_RUNNING)),
  };
}
