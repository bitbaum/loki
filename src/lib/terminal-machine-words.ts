/**
 * What the Terminal says when the computer behind a session is not doing
 * its part (redesign PRD 2.1, 6.5 "honest offline banner", R0.3's first false
 * status): the machine by its own name, and only what is true of it.
 *
 * "Offline" used to be said whenever the live connection was down. A machine
 * whose runner still reports is on: its connection dropped. Those are two
 * different things to do about (wait a moment, or go and open the laptop),
 * so they are two sentences.
 */
import type { MachineStatus } from "@/lib/status/model";

export type MachineTrouble = "offline" | "not-answering";

export function machineTroubleLine(input: {
  trouble: MachineTrouble;
  /** The machine's status from the one model; null when it was not read. */
  machine: Pick<MachineStatus, "name" | "on" | "lastSeen"> | null;
  /** Its name when the status has none (the kind word). */
  fallbackName: string;
  clock: (ms: number) => string;
}): string {
  const name = input.machine?.name ?? input.fallbackName;
  if (input.trouble === "not-answering") return `${name} isn't answering.`;
  // What that means here, and what to do: on 11 Dec 2026 a laptop in this
  // state took nothing typed in the Terminal for hours and no screen said so.
  if (input.machine?.on)
    return `${name} is on, but its connection to Loki dropped: what you type here does not reach it. It reconnects by itself; if this stays, restart Loki on that machine.`;
  const seen = input.machine?.lastSeen ? Date.parse(input.machine.lastSeen) : NaN;
  return Number.isFinite(seen)
    ? `${name} is off. It last reported at ${input.clock(seen)}.`
    : `${name} is not connected.`;
}
