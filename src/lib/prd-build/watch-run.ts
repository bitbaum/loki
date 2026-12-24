/**
 * The watchdog of a handed-over PRD, acting (redesign PRD 0A.2, item R0.5).
 *
 * lib/prd-build/watchdog.ts is the decision: what happened to a session and
 * what to do. This file is the part that looks and acts, every five minutes
 * (api/crons/prd-watchdog): for each open run marked as a PRD build it reads
 * the session and its machine from the one status model, asks the decision,
 * and
 *
 *   - when a resume is due, reopens the same work folder and conversation
 *     with a prompt that names the item, the step and what failed, closes the
 *     run that stalled, and writes both down;
 *   - when nothing can continue, tells the owner once and looks again by
 *     itself at the time the decision names.
 *
 * `planPrdWatch` is pure and holds every rule; `runPrdWatchdog` only fetches
 * and carries out. What it does not read yet is said where it is not read:
 * commits (so "no commit for an hour" is not judged) and a repeating failed
 * check.
 */
import { aiToolName } from "./tool-name";
import type { PrdBuildMark } from "@/db/schema/orchestration-runs";
import {
  decideWatchdog,
  detectStall,
  recentResumes,
  type SessionObservation,
  type Stall,
  type WatchdogChoice,
} from "./watchdog";
import { choicesFromStatus, type WatchdogChoices } from "./choices";
import { machineNameFor } from "@/lib/machine-name";

export type PrdRunFacts = {
  runId: string;
  mark: PrdBuildMark;
  startedAt: number;
  /** The run's last working beat, epoch ms; null when none was reported. */
  lastProgressAt: number | null;
  aiTool: string;
  model: string | null;
  /** The machine's own name. */
  machine: string;
};

export type PrdSessionFacts = {
  /** The session's terminal is open on its machine. */
  live: boolean;
  /** It is asking the person something. */
  waiting: boolean;
  /** When its screen last printed, epoch ms; null when not reported. */
  lastOutputAt: number | null;
};

export type PrdWatchPlan =
  /** Nothing is wrong, or a planned action is not due yet. */
  | { kind: "none"; clearPlan: boolean }
  /** A stall was just noticed: write down what will happen and when. */
  | { kind: "plan"; nextAt: number; text: string }
  /** The planned resume is due: do it now. */
  | { kind: "resume"; attempt: number; prompt: string; text: string; stall: Stall }
  /** Nothing can continue: tell the owner (once) and look again at `nextAt`. */
  | { kind: "pause"; nextAt: number; tellOwner: boolean; message: string; text: string };

export function planPrdWatch(input: {
  run: PrdRunFacts;
  session: PrdSessionFacts | null;
  /** The machine that holds the session reported recently. */
  machineOn: boolean;
  /**
   * What it may continue on, from the status model (lib/prd-build/choices).
   * Absent: nothing is known, so the session's own AI tool counts as usable
   * and no other is offered.
   */
  choices?: WatchdogChoices;
  now: number;
}): PrdWatchPlan {
  const { run, session, now } = input;
  const mark = run.mark;
  // Its owner paused it: it is quiet because it was asked to be. Nothing is
  // planned, resumed or reported until its owner says go on.
  if (mark.pausedByOwnerAt) return { kind: "none", clearPlan: Boolean(mark.nextAt) };
  const observation: SessionObservation = {
    processAlive: session?.live ?? false,
    runnerAlive: input.machineOn,
    // An open run has no exit contract: a run closes when its handoff says ready.
    exitContractWritten: false,
    waitingOnQuestion: session?.waiting ?? false,
    lastProgressAt: Math.max(run.lastProgressAt ?? 0, session?.lastOutputAt ?? 0) || null,
    // Commits are not read here yet, so "no commit for an hour" is not judged.
    lastCommitAt: now,
    startedAt: run.startedAt,
    repeatedFailure: null,
  };
  const stall = detectStall(observation, now);
  if (!stall) return { kind: "none", clearPlan: Boolean(mark.nextAt) };

  // A pause the owner was told about holds until its time; then look again.
  if (mark.toldOwnerAt && mark.nextAt && now < mark.nextAt) {
    return { kind: "none", clearPlan: false };
  }

  const current: WatchdogChoice = {
    aiTool: run.aiTool,
    model: run.model,
    effort: null,
    machine: run.machine,
  };
  const action = decideWatchdog({
    itemId: mark.item,
    step: mark.step ?? null,
    stall,
    current,
    resumes: mark.resumes ?? [],
    // The other AI tools that are signed in on machines that take work,
    // usable ones first (lib/prd-build/choices, from the status model). Auto
    // mode's scoring of them is not connected yet (R12.3), and nothing here
    // moves a build to another AI tool by itself: a "switch" decision below
    // becomes a pause that names the tool that could continue.
    alternatives: input.choices?.alternatives ?? [],
    // A tool reported out is not resumed on: it would only fail again.
    currentUsable: input.choices?.currentUsable ?? true,
    now,
  });

  if (action.type === "resume") {
    // First sighting: plan it, with the decision's own wait. Later: act once due.
    if (!mark.nextAt || mark.toldOwnerAt) {
      return { kind: "plan", nextAt: action.at, text: action.activity };
    }
    if (now < mark.nextAt) return { kind: "none", clearPlan: false };
    return {
      kind: "resume",
      attempt: action.attempt,
      prompt: action.prompt,
      stall,
      text: `${mark.item}: resumed on ${aiToolName(run.aiTool)} on ${run.machine} (try ${action.attempt}).`,
    };
  }
  if (action.type === "tell-owner") {
    return {
      kind: "pause",
      nextAt: action.retryAt,
      // One message per pause, never one per look.
      tellOwner: !mark.toldOwnerAt || now >= (mark.nextAt ?? 0),
      message: action.message,
      text: action.activity,
    };
  }
  // Another AI tool could continue. Moving a PRD's work to it is the owner's
  // step for now: the pause says which tool cannot, why, and which could.
  const why = input.choices?.currentWhy ?? "it used its tries";
  const could = `${aiToolName(action.to.aiTool)} on ${action.to.machine}`;
  return {
    kind: "pause",
    nextAt: now + 30 * 60_000,
    tellOwner: !mark.toldOwnerAt || now >= (mark.nextAt ?? 0),
    message: `${mark.item} is paused: ${aiToolName(run.aiTool)} on ${run.machine} cannot continue it (${why}). ${could} is signed in and could. Loki does not move a PRD's work to another AI tool by itself yet: start it there from the PRD page, or it continues by itself when ${aiToolName(run.aiTool)} can again. Loki looks again in 30 minutes.`,
    text: `${mark.item}: paused (${why}); ${could} could continue it.`,
  };
}

/** The mark after a resume: one more try counted, the plan cleared. */
export function markAfterResume(mark: PrdBuildMark, now: number): PrdBuildMark {
  return {
    ...mark,
    resumes: [...recentResumes(mark.resumes ?? [], now), now],
    nextAt: null,
    nextWhy: null,
    toldOwnerAt: null,
  };
}

// ── Looking and acting ────────────────────────────────────────────────────

export type PrdWatchReport = {
  watched: number;
  planned: string[];
  resumed: string[];
  paused: string[];
  failed: string[];
};

/**
 * One pass over every open run marked as a PRD build. Never throws for one
 * run: a failure is recorded and the others are still looked at.
 */
export async function runPrdWatchdog(now: number = Date.now()): Promise<PrdWatchReport> {
  const { listOpenRuns, mergeRunPayload, closeRunResumed } =
    await import("@/db/queries/orchestration-runs");
  const { emitRunEvent } = await import("@/db/queries/run-events");
  const { loadSessionIndex } = await import("@/lib/session-index-load");
  const { loadMachineNames } = await import("@/lib/machine-names-load");
  const { readStatus } = await import("@/lib/status/read");
  const { getUserProjects } = await import("@/db/queries/user-projects");
  const { resumeLane } = await import("@/lib/lane-resume");
  const { prdBuildClosing } = await import("@/lib/project-dispatch-prompt");
  const { insertActiveAlertOnce } = await import("@/db/queries/alerts");
  const { baseProjectKey } = await import("@/lib/run-tab");

  const report: PrdWatchReport = { watched: 0, planned: [], resumed: [], paused: [], failed: [] };
  const runs = (await listOpenRuns(0)).filter((r) => r.payload?.prdBuild);
  const byUser = new Map<string, typeof runs>();
  for (const r of runs) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);

  for (const [userId, mine] of byUser) {
    const [sessions, status, names] = await Promise.all([
      loadSessionIndex(userId, now).catch(() => []),
      readStatus(userId, new Date(now)).catch(() => null),
      loadMachineNames(userId),
    ]);
    for (const row of mine) {
      report.watched += 1;
      const mark = row.payload!.prdBuild!;
      const label = `${mark.slug} ${mark.item}`;
      try {
        const session = sessions.find((s) => s.tab?.toLowerCase() === mark.tab.toLowerCase());
        const channel = session?.machine ?? row.payload?.oneOffChannel ?? "cloud";
        const machine = status?.machines.find((m) => m.channel === channel) ?? null;
        const plan = planPrdWatch({
          run: {
            runId: row.id,
            mark,
            startedAt: row.startedAt.getTime(),
            lastProgressAt: row.payload?.lastProgressAt
              ? Date.parse(row.payload.lastProgressAt)
              : null,
            aiTool: session?.provider ?? row.adapter ?? "claude",
            model: session?.model ?? row.payload?.model ?? null,
            machine: machine?.name ?? machineNameFor(names, channel),
          },
          session: session
            ? {
                live: session.liveness === "live_pty",
                waiting: session.state === "waiting",
                lastOutputAt: session.lastOutputAt ? Date.parse(session.lastOutputAt) : null,
              }
            : null,
          // A status that could not be read is not a machine that is off.
          machineOn: machine ? machine.on : status === null,
          choices: choicesFromStatus(status, {
            aiTool: session?.provider ?? row.adapter ?? "claude",
            channel,
          }),
          now,
        });

        if (plan.kind === "none") {
          if (plan.clearPlan)
            await mergeRunPayload(row.id, { prdBuild: { ...mark, nextAt: null, nextWhy: null } });
          continue;
        }
        if (plan.kind === "plan") {
          await mergeRunPayload(row.id, {
            prdBuild: { ...mark, nextAt: plan.nextAt, nextWhy: plan.text, toldOwnerAt: null },
          });
          void emitRunEvent(row.id, userId, "watchdog", { action: "planned", text: plan.text });
          report.planned.push(label);
          continue;
        }
        if (plan.kind === "pause") {
          await mergeRunPayload(row.id, {
            prdBuild: {
              ...mark,
              nextAt: plan.nextAt,
              nextWhy: plan.text,
              toldOwnerAt: plan.tellOwner ? now : (mark.toldOwnerAt ?? now),
            },
          });
          void emitRunEvent(row.id, userId, "watchdog", { action: "paused", text: plan.text });
          if (plan.tellOwner) {
            await insertActiveAlertOnce({
              userId,
              type: "prd_build_paused",
              severity: "urgent",
              title: `${mark.item} is paused`,
              description: plan.message,
              actionUrl: "/inbox",
            });
          }
          report.paused.push(label);
          continue;
        }
        // Resume: the same folder and conversation, told what happened.
        const projects = await getUserProjects(userId);
        const resumed = await resumeLane(userId, {
          tab: mark.tab,
          plan: {
            kind: "resume",
            resumeOf: row.id,
            project: baseProjectKey(mark.tab),
            provider: row.adapter ?? "claude",
            machine: channel,
          },
          projects,
          prompt: `${plan.prompt}\n\n${prdBuildClosing()}`,
          label: `Resume ${mark.item}`,
          images: [],
          title: row.payload?.sessionTitle ?? null,
          model: row.payload?.model ?? null,
          prdBuild: markAfterResume(mark, now),
        });
        const newRunId = typeof resumed.body.runId === "string" ? resumed.body.runId : null;
        if (resumed.status !== 200 || !newRunId) {
          // The folder is gone, or the project is: nothing to resume into.
          await mergeRunPayload(row.id, {
            prdBuild: { ...mark, nextAt: now + 30 * 60_000, nextWhy: "The resume was refused." },
          });
          void emitRunEvent(row.id, userId, "watchdog", {
            action: "paused",
            text: `${mark.item}: the resume was refused (${String(resumed.body.error ?? resumed.status)}).`,
          });
          report.failed.push(label);
          continue;
        }
        await closeRunResumed(row.id, userId, newRunId);
        void emitRunEvent(newRunId, userId, "watchdog", { action: "resumed", text: plan.text });
        report.resumed.push(label);
      } catch (e) {
        console.error(`[prd-watchdog] ${label}:`, e);
        report.failed.push(label);
      }
    }
  }
  return report;
}
