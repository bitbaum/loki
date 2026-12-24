/**
 * Which machine a message to a session is for.
 *
 * A session is known by its tab name, and the same name can be open on Loki
 * Cloud and on a computer at once. A message that did not say which went
 * wherever the project's setting pointed, so words meant for one session were
 * typed into the other. A caller names the machine; one that does not is
 * refused when the name is open in two places and nothing else decides it.
 */
import { UNNAMED_COMPUTER, machineNameFor, type MachineNames } from "@/lib/machine-name";
import { isHeartbeatFresh } from "@/lib/builder-presence";
import { isBuilderChannel, type BuilderChannel } from "@/lib/constants/statuses";

type Report = {
  channel: string;
  observedAt: Date | null;
  openTabs: readonly string[] | null;
};

export const WHICH_MACHINE_CODE = "which-machine";

/** Where a tab of this name is open now, by the machines' own recent reports. */
export function machinesWithTab(
  tab: string,
  reports: readonly Report[],
  now: number,
): BuilderChannel[] {
  const name = tab.toLowerCase();
  const open = new Set<BuilderChannel>();
  for (const report of reports) {
    if (!isBuilderChannel(report.channel) || !isHeartbeatFresh(report.observedAt, now)) continue;
    if ((report.openTabs ?? []).some((t) => t.toLowerCase() === name)) open.add(report.channel);
  }
  return [...open];
}

export type SessionMachine =
  | { kind: "on"; channel: BuilderChannel }
  /** Open nowhere that reports, and nobody named a machine. */
  | { kind: "unknown" }
  | { kind: "which"; channels: BuilderChannel[] };

/**
 * The caller's word first, then the project's own setting, then the one place
 * it is open. Two places and no word is a question, not a guess.
 */
export function sessionMachine(input: {
  asked?: BuilderChannel | null;
  /** The machine the project is tied or set to; null when nobody chose one. */
  chosen?: BuilderChannel | null;
  open: readonly BuilderChannel[];
}): SessionMachine {
  const named = input.asked ?? input.chosen ?? null;
  if (named) return { kind: "on", channel: named };
  if (input.open.length > 1) return { kind: "which", channels: [...input.open] };
  return input.open[0] ? { kind: "on", channel: input.open[0] } : { kind: "unknown" };
}

const placeName = (names: MachineNames, channel: BuilderChannel) => {
  const name = machineNameFor(names, channel);
  return name === UNNAMED_COMPUTER ? "a computer" : name;
};

export function whichMachineBody(
  title: string,
  channels: readonly BuilderChannel[],
  names: MachineNames,
) {
  const places = channels.map((channel) => ({ channel, name: placeName(names, channel) }));
  return {
    ok: false as const,
    code: WHICH_MACHINE_CODE,
    error: `“${title}” is open on ${places.map((p) => p.name).join(" and on ")}. This was not sent: open the one you mean in the Terminal and send it there.`,
    nextStep: `Send it again with "channel": ${places.map((p) => `"${p.channel}" for ${p.name}`).join(", or ")}.`,
    machines: places,
  };
}
