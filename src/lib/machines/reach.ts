/**
 * What can be done with one computer from another device, part by part: its
 * terminal, its screen, its keyboard and mouse.
 *
 * Each part has its own state, from what that computer itself reported. Being
 * on is never shown as being ready. A part that is not ready says the one
 * thing to do, and a part the computer did not report says so: nothing is
 * guessed. A ready part says what happens at that computer when it is used,
 * because a question waiting there is part of the truth.
 *
 * Pure: the card in, the rows out.
 */
import { MACHINES_COPY } from "@/config/machines";
import { hostGap, type HostInput } from "@/lib/remote-capability";
import { MACHINE_NOT_CONNECTED } from "@/lib/status/model";

const C = MACHINES_COPY.profile.reach;

/** ready: works now. todo: one thing first. no: not possible there. unknown: not reported. */
export type ReachState = "ready" | "todo" | "no" | "unknown";

export type ReachPart = {
  id: "terminal" | "screen" | "control";
  label: string;
  state: ReachState;
  /** The state in a word or two, beside the label. */
  word: string;
  /** What happens when it is used, or the one thing to do first. */
  note?: string;
  /** The line to run on that computer, where the thing to do is one line. */
  command?: string;
};

export type ReachInput = HostInput & {
  /** It reports and what is sent to it arrives (lib/status/model takesWork). */
  takesWork: boolean;
  /** The person allowed it without a question from Loki, while that computer is unlocked. */
  allowViewAway?: boolean;
  allowControlAway?: boolean;
};

const part = (
  id: ReachPart["id"],
  state: ReachState,
  note?: string,
  command?: string,
): ReachPart => ({
  id,
  label: C.parts[id],
  state,
  word: C.states[state],
  ...(note ? { note } : {}),
  ...(command ? { command } : {}),
});

/**
 * What happens at that computer when the part is used. With Loki's own
 * question off, the desktop there still asks once more unless it keeps the
 * earlier yes.
 */
function askNote(away: boolean | undefined, kept: boolean | undefined, without: string): string {
  if (!away) return C.asksFirst;
  return kept === false ? C.desktopAsks : without;
}

function screenPart(input: ReachInput): ReachPart {
  const gap = hostGap(input);
  if (gap) return part("screen", gap.fixable ? "todo" : "no", gap.text, gap.command);
  return part(
    "screen",
    "ready",
    askNote(input.allowViewAway, input.screen?.standing?.view, C.shows),
  );
}

/** Keyboard and mouse need the screen, so the screen's state comes first. */
function controlPart(input: ReachInput, screen: ReachPart): ReachPart | null {
  // No screen there: nothing to use, and nothing more to say.
  if (screen.state === "no") return null;
  const report = input.screen;
  if (report?.canControl === false) {
    if (report.controlLack === "xdotool") return part("control", "todo", C.noXdotool(input.name));
    return part(
      "control",
      "no",
      report.controlLack === "desktop-input" ? C.noDesktopInput(input.name) : C.noSystem,
    );
  }
  if (screen.state !== "ready") return part("control", "todo", C.needsScreen);
  if (report?.canControl !== true)
    // A Loki Desktop that does not say yet. Without the Linux desktop's own
    // service it could not before either, and the page said so; otherwise
    // nothing is known.
    return report?.portal === false
      ? part("control", "no", C.noYet)
      : part("control", "unknown", C.notReported);
  return part(
    "control",
    "ready",
    askNote(input.allowControlAway, report.standing?.control, C.works),
  );
}

/**
 * The rows in one line, for a list an AI tool reads. A row's note goes with
 * it, and the line to run: whoever reads only this line still learns that a
 * question waits at that computer, or what to do first.
 */
export function reachLine(parts: readonly ReachPart[]): string {
  return parts
    .map((p) => {
      const said = `${p.label} ${p.word}`.toLowerCase();
      const more = [p.note, p.command].filter(Boolean).join(" ");
      return more ? `${said} (${more})` : said;
    })
    .join("; ");
}

/** The rows for a computer that is on; null for one that is off. */
export function machineReach(input: ReachInput): ReachPart[] | null {
  if (!input.online) return null;
  const screen = screenPart(input);
  const parts = [part("terminal", "ready"), screen, controlPart(input, screen)].filter(
    (p): p is ReachPart => p !== null,
  );
  if (input.takesWork) return parts;
  // It reports, and nothing sent to it arrives: no part can start. The first
  // row says why, the others that they wait for the same thing.
  return parts.map((p) =>
    p.state === "ready"
      ? part(p.id, "todo", p.id === "terminal" ? MACHINE_NOT_CONNECTED : C.needsConnection)
      : p,
  );
}
