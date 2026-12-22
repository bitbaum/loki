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
  /** The same line where nothing beside it says what it is about. */
  sentence: string;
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
      sentence: "The builder has not reported yet.",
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

  const inTerminals = machines.flatMap((m) => {
    const fromSessions = m.sessions
      .filter((session) => session.state === "working")
      .map((session) => ({
        name: session.label?.trim() || projectTitle({ name: session.tab }),
        aiTool: session.aiTool,
        machine: m.name,
        tab: session.tab.toLowerCase(),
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
        tab: (session.name ?? session.id).toLowerCase(),
      }));
  });
  // A run the terminals did not show as working still counts once.
  const seen = new Set(inTerminals.map((r) => r.tab));
  const running = [
    ...inTerminals,
    ...(status.workingRuns ?? [])
      .filter((r) => !seen.has(r.tab.toLowerCase()))
      .map((r) => ({ name: r.project, aiTool: r.aiTool, machine: r.machine, tab: r.tab })),
  ].map(({ name, aiTool, machine }) => ({ name, aiTool, machine }));

  if (!connected) {
    const seen = lastSeenLabel ? ` Last heard from ${lastSeenLabel}.` : "";
    return {
      running,
      builderOffline: true,
      lastSeenLabel,
      text: `The builder is offline.${seen}`,
      sentence: `The builder is offline.${seen}`,
    };
  }
  if (running.length === 0) {
    return {
      running,
      builderOffline: false,
      lastSeenLabel,
      text: "Nothing is being built right now.",
      sentence: "Nothing is being built right now.",
    };
  }
  const first = running[0]!;
  const on = [first.aiTool, first.machine].filter(Boolean).join(", ");
  const more = running.length > 1 ? `, and ${running.length - 1} more` : "";
  const text = `${first.name}${on ? ` on ${on}` : ""}${more}.`;
  return {
    running,
    builderOffline: false,
    lastSeenLabel,
    text,
    sentence: `Working now: ${text}`,
  };
}
