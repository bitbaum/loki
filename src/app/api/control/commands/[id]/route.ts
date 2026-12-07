import { NextRequest, NextResponse } from "next/server";
import {
  getCommandById,
  holdCommandForSlot,
  markCommandExecuted,
  slotQueuePosition,
} from "@/db/queries/pending-commands";
import { classifyExecutionFailure, EXECUTION_STATUS } from "@/lib/execution-status";
import { isSessionEndedError } from "@/lib/session-steer";
import { SESSION_ENDED_CODE } from "@/lib/session-ended";
import {
  closeRunUndelivered,
  getOrchestrationRunById,
  mergeRunPayload,
  stampRunDelivered,
  stampRunInjectAck,
} from "@/db/queries/orchestration-runs";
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
import {
  decideModelLimit,
  failOverToCodex,
  failoverBlocker,
  sendAgainOnFallbackModel,
} from "@/lib/model-limit-fallback";
import { loadRunTrack } from "@/lib/run-track-load";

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
  const heldFor = (command.payload as { heldFor?: unknown } | null)?.heldFor;
  const held =
    !command.executedAt && heldFor === "builder-full"
      ? {
          code: "builder-full" as const,
          line: EXECUTION_STATUS["builder-full"].line,
          position: await slotQueuePosition(userId, id).catch(() => null),
        }
      : !command.executedAt && heldFor === "next-idle"
        ? {
            code: "next-idle" as const,
            line: "The session is mid-task. This is applied at its next idle point.",
            position: null,
          }
        : null;
  return NextResponse.json({
    ...(held ? { held } : {}),
    // A refusal on the builder is said as one, with its reason — never as ok.
    ...(command.executedAt && (command.result as { ok?: boolean } | null)?.ok === false
      ? {
          rejected: true,
          rejectedReason:
            (command.result as { error?: string } | null)?.error ?? "The builder refused it.",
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
  const error = typeof body.error === "string" ? body.error : undefined;
  const text = typeof body.text === "string" ? body.text : undefined;
  // warning/verified previously fell on the floor here — the runner's honest
  // "injected, but the agent isn't generating" never reached the DB or UI.
  const warning = typeof body.warning === "string" ? body.warning : undefined;
  const verified = typeof body.verified === "boolean" ? body.verified : undefined;
  // Stage 2 (workspace addressing): which workspace served this command.
  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : undefined;
  // The runner's own injection time. It acks only after checking the agent is
  // generating (up to 8s), so ack time is too late a floor for fast tasks.
  const deliveredAt = typeof body.deliveredAt === "string" ? body.deliveredAt : undefined;
  // open_shell: the runner holds the tab's key for the sealed key lane.
  const sealed = body.sealed === true ? true : undefined;

  // A full builder is not a failure: the work goes back in the queue and
  // starts when a place frees (lib/execution-status `builder-full`). The
  // caller is not asked to try again, and nobody is asked to close a session.
  // The same for a model change that waits for its session to go idle: held,
  // tried again, applied at the next idle point — and failed honestly only
  // when the session never goes idle inside the hold's limit.
  const heldFor =
    ok || !error
      ? null
      : classifyExecutionFailure(error) === "builder-full"
        ? ("builder-full" as const)
        : error.startsWith("next-idle:")
          ? ("next-idle" as const)
          : null;
  if (heldFor) {
    if (await holdCommandForSlot(id, userId, error ?? heldFor, heldFor).catch(() => false)) {
      return NextResponse.json({ ok: true, held: heldFor });
    }
  }

  const updated = await markCommandExecuted(id, userId, {
    ok,
    text,
    error,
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
    if (runId) {
      if (!ok) {
        void emitRunEvent(runId, userId, "blocked", {
          reason: error ?? "runner error",
          workspaceId,
        });
        // Read before closing: a refusal at a MODEL's usage limit is answered
        // by the model rule (lib/model-limit-fallback), not by a provider switch.
        const openRun = await getOrchestrationRunById(userId, runId).catch(() => null);
        const limit = decideModelLimit(error, openRun);
        if (limit.kind === "refuse") {
          // Asked for by name: refused with the limit and the way on said,
          // never switched behind the caller's back.
          await closeRunUndelivered(runId, userId, limit.reason).catch(() => {});
          return NextResponse.json({ ok: true, modelLimit: "refused" });
        }
        if (limit.kind === "fallback") {
          // Not asked for: the same request again, once, on Sonnet. Marked
          // BEFORE the close so a caller waiting on the run sees a second run
          // coming, and the loop guard holds if this is retried.
          await mergeRunPayload(runId, { modelFallbackTo: limit.to }).catch(() => false);
          await closeRunUndelivered(runId, userId, limit.reason, {
            notify: false,
            ladder: false,
          }).catch(() => {});
          await sendAgainOnFallbackModel(
            userId,
            runId,
            limit.to,
            openRun?.payload?.model ?? limit.family,
          );
          return NextResponse.json({ ok: true, modelLimit: "fallback" });
        }
        if (limit.kind === "failover") {
          // Claude's shared limit: Sonnet is out too. Codex, said loudly, or
          // a loud refusal naming why Codex cannot take it. Never Grok.
          const blocked = await failoverBlocker(userId, openRun?.projectId ?? null);
          if (blocked) {
            await mergeRunPayload(runId, { providerFailoverError: blocked }).catch(() => false);
            await closeRunUndelivered(
              runId,
              userId,
              `Claude's usage limit is reached (${limit.evidence}); every Claude model shares it, so this run never started. ` +
                `Loki could not move it to Codex: ${blocked}`,
            ).catch(() => {});
            return NextResponse.json({ ok: true, modelLimit: "claude-limit-no-codex" });
          }
          await mergeRunPayload(runId, { providerFailoverTo: limit.to }).catch(() => false);
          await closeRunUndelivered(runId, userId, limit.reason).catch(() => {});
          await failOverToCodex(userId, runId, limit);
          return NextResponse.json({ ok: true, modelLimit: "failover" });
        }
        // The prompt never landed — the run can't produce a handoff. Close it
        // now so it doesn't head-of-line block the project's queued dispatches.
        await closeRunUndelivered(runId, userId, error ?? "runner error").catch(() => {});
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
          error,
          run?.payload ?? null,
          run?.adapter ?? null,
        ).then((r) =>
          r.reason === "not-feedback"
            ? autoRetryProjectRunAfterNack(userId, runId, error, run?.payload ?? null)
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
