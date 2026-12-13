/**
 * Who may use whose machine, and what happens to a shared job when the
 * machine's owner comes back (redesign PRD 7.11; items R12.5, R12.6).
 *
 * Pure rules. They decide; nothing here starts, pauses or moves a job, and
 * nothing is stored: the sharing rules per person and machine, the consents
 * and the ledger need tables (a migration, the owner of Loki's yes).
 *
 * The owner's machine always comes first: a shared job steps aside the
 * moment its owner is back, without anyone confirming anything.
 */
import type { JobNeeds } from "@/config/job-needs";
import { placeJob, type MachineProfile, type Placement } from "./placement";

/** The five modes an owner chooses from, per person and per machine. */
export type SharingMode = "trusted" | "ask" | "idle" | "allowance" | "paid";

export type SharingRule = {
  mode: SharingMode;
  /** "trusted": the people whose jobs start without asking. */
  trusted?: readonly string[];
  /** "ask": an unanswered request is refused after this long. */
  askTimeoutMs?: number;
  /** "allowance": the people it holds for, and the hours a day each may use. */
  allowance?: { people: readonly string[]; hoursPerDay: number };
};

/** Proposal: an unanswered request is refused after ten minutes. */
export const ASK_TIMEOUT_MS = 10 * 60_000;

export type ShareRequest = {
  person: string;
  /** When the owner was asked, epoch ms; null when not asked yet. */
  askedAt: number | null;
  /** The owner's answer; null while there is none. */
  answer: "allowed" | "refused" | null;
  /** Hours this person already used on this machine today. */
  usedHoursToday: number;
  /** Hours the job is expected to take. */
  hours: number;
};

export type ShareDecision =
  | { start: true; why: string }
  /** ask: the owner is to be asked now. wait: nothing to do but wait. */
  | { start: false; next: "ask" | "wait" | "refused"; why: string };

export function mayStart(
  rule: SharingRule,
  request: ShareRequest,
  machine: { ownerUsing: boolean | null; paidSharingOpen: boolean },
  now: number,
): ShareDecision {
  // Whatever the mode, never beside the owner. Not reported is not "away".
  const ownerAway = machine.ownerUsing === false;

  if (rule.mode === "trusted") {
    if (!rule.trusted?.includes(request.person))
      return {
        start: false,
        next: "refused",
        why: "Its owner has not named you for this machine.",
      };
    return ownerAway
      ? { start: true, why: "Its owner lets your jobs start without asking." }
      : {
          start: false,
          next: "wait",
          why: "Its owner is using it. The job starts when they stop.",
        };
  }

  if (rule.mode === "ask") {
    if (request.answer === "refused")
      return { start: false, next: "refused", why: "Its owner said no." };
    if (request.answer === "allowed")
      return ownerAway
        ? { start: true, why: "Its owner allowed this job." }
        : {
            start: false,
            next: "wait",
            why: "Allowed, and its owner is using it now. The job starts when they stop.",
          };
    if (request.askedAt === null)
      return { start: false, next: "ask", why: "Its owner is asked each time." };
    const timeout = rule.askTimeoutMs ?? ASK_TIMEOUT_MS;
    return now - request.askedAt >= timeout
      ? {
          start: false,
          next: "refused",
          why: `Its owner did not answer within ${Math.round(timeout / 60_000)} minutes, which counts as no.`,
        }
      : { start: false, next: "wait", why: "Waiting for its owner to allow it." };
  }

  if (rule.mode === "idle") {
    return ownerAway
      ? { start: true, why: "The machine is idle and open while it is." }
      : {
          start: false,
          next: "wait",
          why: "Open only while idle. The job starts when its owner stops using it.",
        };
  }

  if (rule.mode === "allowance") {
    const a = rule.allowance;
    if (!a || !a.people.includes(request.person))
      return { start: false, next: "refused", why: "You have no allowance on this machine." };
    const left = a.hoursPerDay - request.usedHoursToday;
    if (request.hours > left)
      return {
        start: false,
        next: "wait",
        why: `Your allowance here is ${a.hoursPerDay} hours a day and ${Math.max(0, Math.round(left * 10) / 10)} are left today.`,
      };
    return ownerAway
      ? { start: true, why: "Inside your allowance on this machine." }
      : {
          start: false,
          next: "wait",
          why: "Its owner is using it. The job starts when they stop.",
        };
  }

  // paid
  if (!machine.paidSharingOpen)
    return { start: false, next: "refused", why: "Paid sharing is not open yet." };
  return ownerAway
    ? { start: true, why: "Paid, at the price shown before the job started." }
    : { start: false, next: "wait", why: "Its owner is using it. The job starts when they stop." };
}

export type SharedJob = {
  name: string;
  /** Cheap to start again (a check, a test run, a build with caches), or saved at steps. */
  resume: "restart" | "checkpoint";
  /** When progress was last saved, epoch ms; null when never. */
  savedAt: number | null;
  /** It used secrets its owner allowed on trusted machines only. */
  secretsForTrustedOnly: boolean;
};

export type MoveDecision = {
  /** Always: the job stops using the machine at once. Nobody is asked. */
  stepAside: true;
  /** Where it continues, or null when it waits. */
  to: Placement["chosen"];
  how: "restart" | "continue" | "wait";
  /** The quiet line the job's owner sees in Activity. */
  activity: string;
};

/**
 * The machine's owner is back (or the machine went offline): the job steps
 * aside and continues elsewhere by the placement rule, with nobody asked. A
 * job that used secrets for trusted machines only does not go to a machine
 * of a person its owner did not name; it waits for a trusted one.
 */
export function moveSharedJob(input: {
  job: SharedJob;
  from: { id: string; name: string };
  because: "owner-back" | "offline";
  needs: JobNeeds;
  machines: readonly MachineProfile[];
  /** Machines of people the job's owner trusts (their own count already). */
  trustedMachineIds: ReadonlySet<string>;
  now: number;
  at?: (ms: number) => string;
}): MoveDecision {
  const { job, from } = input;
  const candidates = input.machines.filter(
    (m) =>
      m.id !== from.id &&
      (!job.secretsForTrustedOnly || m.tier === "own" || input.trustedMachineIds.has(m.id)),
  );
  const placement = placeJob(input.needs, candidates, input.now, input.at);
  const why = input.because === "owner-back" ? "its owner came back" : "it went offline";
  if (!placement.chosen) {
    const heldBack =
      job.secretsForTrustedOnly && input.machines.some((m) => m.id !== from.id)
        ? " It carries secrets for trusted machines only."
        : "";
    return {
      stepAside: true,
      to: null,
      how: "wait",
      activity: `${job.name} left ${from.name} because ${why}. It waits for a machine with room and continues then.${heldBack}`,
    };
  }
  const continues = job.resume === "checkpoint" && job.savedAt !== null;
  return {
    stepAside: true,
    to: placement.chosen,
    how: continues ? "continue" : "restart",
    activity: `${job.name} moved from ${from.name} to ${placement.chosen.name} because ${why}. ${
      continues
        ? `It continues from the step saved at ${(input.at ?? utcClock)(job.savedAt!)}.`
        : "It starts again there."
    }`,
  };
}

const utcClock = (ms: number) => new Date(ms).toISOString().slice(11, 16);
