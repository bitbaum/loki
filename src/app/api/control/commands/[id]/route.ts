import { NextRequest, NextResponse } from "next/server";
import {
  getCommandById,
  holdCommandForSlot,
  markCommandExecuted,
} from "@/db/queries/pending-commands";
import { placeInLine } from "@/db/queries/queue-wait";
import { executionLineFor, builderSlotWaitLine, parseLaneHold } from "@/lib/execution-status";
import { isSessionEndedError } from "@/lib/session-steer";
import { SESSION_ENDED_CODE } from "@/lib/session-ended";
import {
  closeRunUndelivered,
  getOrchestrationRunById,
  stampRunDelivered,
  stampRunInjectAck,
  stampRunMachine,
} from "@/db/queries/orchestration-runs";
import { getOwnMachine } from "@/db/queries/machines";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { emitRunEvent } from "@/db/queries/run-events";
import { getApiUserId } from "@/lib/session";
import {
  alignLiveViewWithTrack,
  deriveDispatchLiveStatus,
  type CommandLiveInput,
} from "@/lib/dispatch-status";
import { autoReimplementAfterRunnerNack } from "@/lib/feedback/auto-reimplement";
import { autoRetryProjectRunAfterNack } from "@/lib/project-retry";
import { runHandoff } from "@/lib/run-handoff";
import { loadRunTrack } from "@/lib/run-track-load";
import { redactSecrets } from "@/lib/secret-redact";
import { notePushTokenRefused } from "@/lib/alerts/push-token-refused";

/** The machine a command was sent to: the one it names, else the one whose
 *  report Loki holds for that channel. */
async function machineThatTook(userId: string, channel: "local" | "cloud", sentTo: unknown) {
  const named =
    typeof sentTo === "string" ? await getOwnMachine(userId, sentTo).catch(() => null) : null;
  if (named) return { channel, hostname: named.name, computer: named.machineId };
  const machine = (await getRuntimeSnapshot(userId, channel).catch(() => null))?.machine;
  const computer = machine?.capacity?.machine_id;
  return { channel, hostname: machine?.hostname ?? null, ...(computer ? { computer } : {}) };
}

// GET /api/control/commands/:id — live dispatch status the transcript footer
// polls so a dispatch shows queued → picked up → ran/failed instead of a frozen
// "starting shortly". Scoped to the owner; returns a settled `terminal` flag so
// the client can stop polling.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const command = await getCommandById(id);
  if (!command || command.userId !== userId) {
    return NextResponse.json({ error: "Command not found" }, { status: 404 });
  }
  const runId = (command.payload as { runId?: unknown } | null)?.runId;
  const run =
    typeof runId === "string"
      ? await getOrchestrationRunById(userId, runId).catch(() => null)
      : null;
  const view = deriveDispatchLiveStatus({
    claimedAt: command.claimedAt,
    executedAt: command.executedAt,
    result: (command.result ?? null) as CommandLiveInput["result"],
    run: run
      ? {
          state: run.state,
          outcome: run.outcome,
          payload: run.payload ? { error: run.payload.error } : null,
        }
      : null,
  });
  // Where the change is — the same track Watch draws (lib/run-track-load) —
  // and, once the run is over, what it did and what comes next, so the chat
  // card can say it instead of linking away.
  const loaded = run
    ? await loadRunTrack(userId, run, { known: { claimed: command.claimedAt } }).catch(() => null)
    : null;
  // Held for a place on a full builder: said as a queue position, in the
  // status model's words, so a caller polls nothing else to know it waits.
  const payload = command.payload as {
    heldFor?: unknown;
    heldReason?: unknown;
    heldLane?: unknown;
  } | null;
  const heldFor = payload?.heldFor;
  const lane = parseLaneHold(payload?.heldLane);
  // Named only when it is this person's own session: a shared builder also
  // carries other people's.
  const ownTabs =
    lane?.holder && !command.executedAt
      ? ((await getRuntimeSnapshot(userId, "cloud").catch(() => null))?.openTabs ?? [])
      : [];
  const holder =
    lane?.holder && ownTabs.includes(lane.holder.tab)
      ? { tab: lane.holder.tab, gb: Math.round((lane.holder.bytes / 1024 ** 3) * 10) / 10 }
      : null;
  const held =
    !command.executedAt && heldFor === "builder-full"
      ? {
          code: "builder-full" as const,
          line: builderSlotWaitLine(lane ?? payload?.heldReason),
          position: await placeInLine(userId, id).catch(() => null),
          holder,
        }
      : !command.executedAt && heldFor === "next-idle"
        ? {
            code: "next-idle" as const,
            line: "The session is mid-task. This is applied at its next idle point.",
            position: null,
          }
        : null;
  return NextResponse.json({
    claimed: Boolean(command.claimedAt),
    executed: Boolean(command.executedAt),
    ...(held ? { held } : {}),
    // A refusal on the builder is said as one, with its reason — never as ok.
    ...(command.executedAt && (command.result as { ok?: boolean } | null)?.ok === false
      ? {
          rejected: true,
          rejectedReason:
            executionLineFor((command.result as { error?: string } | null)?.error) ??
            (command.result as { error?: string } | null)?.error ??
            "The builder refused it.",
          // A resume whose work folder is gone: the same code the route gives
          // when it knows at once (lib/session-ended).
          ...(isSessionEndedError((command.result as { error?: string } | null)?.error)
            ? { code: SESSION_ENDED_CODE }
            : {}),
        }
      : {}),
    // One status: while the run is open, the word is the track's.
    ...alignLiveViewWithTrack(
      view,
      loaded?.track,
      { claimed: Boolean(command.claimedAt), executed: Boolean(command.executedAt) },
      loaded?.canonical,
    ),
    handoff: runHandoff(run?.finishedAt ? run.summary : null),
    follow: view.terminal ? (loaded?.follow ?? null) : null,
    track: loaded?.track ?? null,
  });
}

// Runner calls this to mark a command as executed.
// PATCH /api/control/commands/:id  body: { ok: boolean, error?: string }
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const ok = typeof body.ok === "boolean" ? body.ok : true;
  // Redacted on arrival: a runner's error is a child process's words, and a
  // failing clone's carried the git credential into the run, its events, the
  // UI and an alert (2026-12-13). The write helpers redact again.
  const error = typeof body.error === "string" ? redactSecrets(body.error) : undefined;
  const text = typeof body.text === "string" ? redactSecrets(body.text) : undefined;
  // warning/verified previously fell on the floor here — the runner's honest
  // "injected, but the agent isn't generating" never reached the DB or UI.
  const warning = typeof body.warning === "string" ? redactSecrets(body.warning) : undefined;
  const verified = typeof body.verified === "boolean" ? body.verified : undefined;
  // Stage 2 (workspace addressing): which workspace served this command.
  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : undefined;
  // The runner's own injection time. It acks only after checking the agent is
  // generating (up to 8s), so ack time is too late a floor for fast tasks.
  const deliveredAt = typeof body.deliveredAt === "string" ? body.deliveredAt : undefined;
  // open_shell: the runner holds the tab's key for the sealed key lane.
  const sealed = body.sealed === true ? true : undefined;
  const laneHold = parseLaneHold(body.laneHold);

  // A full builder is not a failure: the work goes back in the queue and
  // starts when a place frees (lib/execution-status `builder-full`). The
  // caller is not asked to try again, and nobody is asked to close a session.
  // The same for a model change that waits for its session to go idle: held,
  // tried again, applied at the next idle point — and failed honestly only
  // when the session never goes idle inside the hold's limit.
  const heldFor = ok
    ? null
    : laneHold
      ? ("builder-full" as const)
      : error?.startsWith("next-idle:")
        ? ("next-idle" as const)
        : null;
  if (heldFor) {
    if (
      await holdCommandForSlot(id, userId, error ?? heldFor, heldFor, laneHold).catch(() => false)
    ) {
      return NextResponse.json({ ok: true, held: heldFor });
    }
  }

  // Waited too long for a place: kept as the code, which classifyExecutionFailure
  // reads back; every surface has its own words for it.
  const failure = laneHold && !ok ? "builder-full" : error;
  const updated = await markCommandExecuted(id, userId, {
    ok,
    text,
    error: failure,
    warning,
    verified,
    workspaceId,
    sealed,
  });
  if (!updated) return NextResponse.json({ error: "Command not found" }, { status: 404 });

  // Run ledger: project the runner's ack onto the dispatch's run. A clean ack
  // = the prompt verifiably submitted; a warning = the agent is blocked
  // (boot dialog, dead credentials, not generating) — visible as an event
  // instead of buried in a result column nobody queries.
  try {
    const command = await getCommandById(id);
    const runId = (command?.payload as { runId?: string } | null)?.runId;
    // GitHub refused the push token: one loud alert, at most hourly.
    if (!ok)
      void notePushTokenRefused(userId, failure, {
        projectKey: (command?.payload as { projectKey?: string } | null)?.projectKey ?? null,
      });
    if (runId) {
      if (!ok) {
        void emitRunEvent(runId, userId, "blocked", {
          reason: failure ?? "runner error",
          workspaceId,
        });
        // The prompt never landed — the run can't produce a handoff. Close it
        // now so it doesn't head-of-line block the project's queued dispatches.
        await closeRunUndelivered(runId, userId, failure ?? "runner error").catch(() => {});
        // A feedback run refused at its last step (usage limit, no
        // generation) gets the second attempt a person would have made —
        // routed around the spent provider. Once; never for a failure that
        // needs a person (auth, missing workspace).
        const run = await getOrchestrationRunById(userId, runId).catch(() => null);
        // Any other project run (Make it happen, a profile dispatch) gets the
        // same one second attempt, on a provider that can answer.
        void autoReimplementAfterRunnerNack(
          userId,
          runId,
          failure,
          run?.payload ?? null,
          run?.adapter ?? null,
        ).then((r) =>
          r.reason === "not-feedback"
            ? autoRetryProjectRunAfterNack(userId, runId, failure, run?.payload ?? null)
            : undefined,
        );
      } else {
        // verified:true = post-prompt generation confirmed → generating hop.
        // verified:false / warning = inject-no-generate → blocked (Needs you).
        // No verdict → submitted only (Starting until progress proves life).
        if (verified === false || warning) {
          void emitRunEvent(runId, userId, "blocked", {
            reason: warning ?? "inject-no-generate",
            workspaceId,
          });
        } else if (verified === true) {
          void emitRunEvent(runId, userId, "generating", { text, workspaceId });
        } else {
          void emitRunEvent(runId, userId, "submitted", { text, workspaceId });
        }
        // Delivery stamp: the close paths use payload.deliveredAt as the
        // handoff-freshness floor for per-run attribution.
        //
        // A runner that does not report its injection time (any build before
        // 2026-11-12, and every runner whose update waits on a drain) gets its
        // claim time instead: the prompt cannot reach the agent before the
        // runner claimed it, and the ack lands up to ~25 s after injection.
        // On 2026-11-12 17:00 a probe's handoff (17:00:00) "predated" its ack
        // (17:00:05) and the run sat at Needs you though the agent had done it.
        await stampRunDelivered(
          runId,
          userId,
          deliveredAt ?? command?.claimedAt?.toISOString() ?? undefined,
        ).catch(() => {});
        // Which machine took it, for Activity and the project's sessions.
        // Only when the command was sent to one channel: a command either
        // runner may take does not say which took it, and nothing is guessed.
        const sentTo = command?.payload as { channel?: unknown; machineId?: unknown } | null;
        const channel = sentTo?.channel;
        if (channel === "local" || channel === "cloud") {
          await stampRunMachine(
            runId,
            userId,
            await machineThatTook(userId, channel, sentTo?.machineId),
          ).catch(() => {});
        }
        // One alive-bit input for Feedback: stamp inject ack onto the run so
        // work-phase does not wait on a separate command join.
        if (typeof verified === "boolean") {
          await stampRunInjectAck(runId, userId, verified, warning ?? null).catch(() => {});
        }
      }
    }
  } catch {
    /* telemetry only — never fail the ack */
  }

  return NextResponse.json({ ok: true });
}
