/**
 * Where each kind of job would go right now, on the account's real machines
 * (docs/architecture/compute-many-machines.md, phase 0; PRD compute-continuity
 * R913).
 *
 * This is advice. It reads the same status every other page reads and runs
 * the placement rule over it; nothing is dispatched from here and no command
 * is routed by it yet. It exists so the rule can be watched against real
 * machines before it is allowed to decide.
 *
 * Pure. A machine whose readings the viewer may not see (Loki Cloud, for an
 * account that does not own it) still takes part in the choice, but its
 * figures are not put into words: the sentence says that it was chosen or
 * not, never how much memory it has.
 */
import { JOB_NEEDS, type JobKind } from "@/config/job-needs";
import type { MachineStatus } from "@/lib/status/model";
import { placeJob } from "./placement";
import { profileOf } from "./profile";

/** The kinds a person recognises, in the order they are shown. */
export const ADVISED_KINDS: readonly JobKind[] = [
  "coding-session",
  "small-check",
  "build",
  "visual-walk",
  "deploy",
  "ai-model",
];

export type PlacementAdvice = {
  kind: JobKind;
  /** The machine's id (today its channel), or null when the job would wait. */
  machineId: string | null;
  machineName: string | null;
  /** Why that one, or why it waits; figures of a hidden machine are left out. */
  sentence: string;
  /** Things close to a limit on the chosen machine. */
  notes: string[];
  /** Each machine that was passed over, and why. */
  passedOver: Array<{ machineId: string; machineName: string; reason: string }>;
};

const HIDDEN_REASON = "it cannot take this job right now";

export function advisePlacement(
  machines: readonly MachineStatus[],
  now: number,
  options: {
    /** Ids of machines whose readings this viewer may not see. */
    hidden?: ReadonlySet<string>;
    at?: (ms: number) => string;
  } = {},
): PlacementAdvice[] {
  const hidden = options.hidden ?? new Set<string>();
  const profiles = machines.map(profileOf);
  return ADVISED_KINDS.map((kind) => {
    const placed = placeJob(JOB_NEEDS[kind], profiles, now, options.at);
    const passedOver = placed.dropped.map((d) => ({
      machineId: d.id,
      machineName: d.name,
      reason: hidden.has(d.id) ? HIDDEN_REASON : d.reason,
    }));
    const not = passedOver.map((d) => `Not ${d.machineName}: ${d.reason}.`).join(" ");
    const chosen = placed.chosen;
    // The rule's own sentence carries figures; rebuild it when any machine in
    // it is hidden, and use it as written otherwise.
    const touchesHidden =
      (chosen && hidden.has(chosen.id)) || placed.dropped.some((d) => hidden.has(d.id));
    const sentence = !touchesHidden
      ? placed.sentence
      : chosen
        ? `${chosen.name}${hidden.has(chosen.id) ? "" : `: ${chosen.why}`}.${not ? ` ${not}` : ""}`
        : machines.length === 0
          ? placed.sentence
          : `Waiting for a machine with room. ${not}`;
    return {
      kind,
      machineId: chosen?.id ?? null,
      machineName: chosen?.name ?? null,
      sentence,
      notes: chosen && !hidden.has(chosen.id) ? chosen.notes : [],
      passedOver,
    };
  });
}
