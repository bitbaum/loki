/**
 * One sentence for "what is running", read from the status model.
 * Inbox, Compute, Activity and the workbench all use this, so they cannot
 * disagree about whether work is in flight.
 */
import { projectTitle } from "@/lib/project-display";
import { ownerClock, type Status } from "./model";

export type WorkLine = {
  running: { name: string; aiTool: string | null; machine: string | null }[];
  builderOffline: boolean;
  lastSeenLabel: string | null;
  text: string;
};

export function workLine(
  status: Status | null,
  clock: (ms: number) => string = ownerClock,
): WorkLine {
  if (!status) {
    return {
      running: [],
      builderOffline: true,
      lastSeenLabel: null,
      text: "The builder has not reported yet.",
    };
  }
  const machines = status.machines;
  const connected = machines.some((m) => m.on);
  const lastSeen = machines
    .map((m) => m.lastSeen)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);
  const lastSeenLabel = lastSeen ? clock(Date.parse(lastSeen)) : null;

  const running = machines.flatMap((m) => {
    const fromSessions = m.sessions
      .filter((session) => session.state === "working")
      .map((session) => ({
        name: session.label?.trim() || projectTitle({ name: session.tab }),
        aiTool: session.aiTool,
        machine: m.name,
      }));
    if (fromSessions.length > 0) return fromSessions;
    // Census is the same model's second list of the same sessions. If the
    // pane list named none as working, still count what the tools themselves
    // reported as working, so three screens cannot disagree.
    return (m.census?.sessions ?? [])
      .filter((session) => session.state === "working")
      .map((session) => ({
        name: session.name?.trim() || "a session",
        aiTool: session.tool,
        machine: m.name,
      }));
  });

  if (!connected) {
    const seen = lastSeenLabel ? ` Last heard from ${lastSeenLabel}.` : "";
    return {
      running,
      builderOffline: true,
      lastSeenLabel,
      text: `The builder is offline.${seen}`,
    };
  }
  if (running.length === 0) {
    return {
      running,
      builderOffline: false,
      lastSeenLabel,
      text: "Nothing is being built right now.",
    };
  }
  const first = running[0]!;
  const on = [first.aiTool, first.machine].filter(Boolean).join(", ");
  const more =
    running.length > 1
      ? `, and ${running.length - 1} more ${running.length === 2 ? "session" : "sessions"}`
      : "";
  return {
    running,
    builderOffline: false,
    lastSeenLabel,
    text: `${first.name}${on ? ` on ${on}` : ""}${more}.`,
  };
}
