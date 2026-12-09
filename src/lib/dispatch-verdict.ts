/**
 * The builder's verdict on a dispatch, for a caller that wants it in the same
 * answer (`wait` on POST /api/inject). A queued dispatch answers "queued" at
 * once and the real outcome — started, refused at a model's usage limit, sent
 * again on Sonnet — lands later on the command and its run (DLE-27: Solon's
 * 11:41 inject was refused 35 s after it was queued and the caller never knew).
 */
import { CLAUDE_LIMIT_CODE, MODEL_LIMIT_CODE } from "@/lib/model-limit-fallback";

export type DispatchVerdict = {
  /** True when the dispatch was refused and nothing is running for it. */
  refused: boolean;
  body: Record<string, unknown>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type RunView = {
  state?: string | null;
  outcome?: string | null;
  finishedAt?: Date | string | null;
  payload?: {
    error?: string;
    modelFallbackTo?: string;
    modelFallbackRunId?: string;
    modelFallbackError?: string;
    providerFailoverTo?: string;
    providerFailoverRunId?: string;
    providerFailoverError?: string;
  } | null;
} | null;

/** Pure: what a finished run's record says. `null` = not settled yet. */
export function verdictFromRun(
  run: RunView,
  command: { ok?: boolean; error?: string } | null,
): DispatchVerdict | null {
  const p = run?.payload ?? null;
  if (p?.providerFailoverTo) {
    // Claude's whole limit: moved to Codex, loudly. Wait for the new run.
    if (p.providerFailoverRunId) {
      return {
        refused: false,
        body: {
          verdict: "failover",
          code: CLAUDE_LIMIT_CODE,
          agent: p.providerFailoverTo,
          providerFailover: { to: p.providerFailoverTo, runId: p.providerFailoverRunId },
          message: `Claude's usage limit is reached (shared by every Claude model); the same request was moved to ${p.providerFailoverTo}.`,
        },
      };
    }
    if (p.providerFailoverError) {
      return {
        refused: true,
        body: {
          ok: false,
          verdict: "refused",
          code: CLAUDE_LIMIT_CODE,
          error: `${p.error ?? "Claude's usage limit is reached."} Moving it to ${p.providerFailoverTo} failed: ${p.providerFailoverError}`,
        },
      };
    }
    return null;
  }
  if (p?.modelFallbackTo) {
    // The refused run is closed before the second dispatch is sent: wait for it.
    if (p.modelFallbackRunId) {
      return {
        refused: false,
        body: {
          verdict: "fallback",
          code: MODEL_LIMIT_CODE,
          modelFallback: { to: p.modelFallbackTo, runId: p.modelFallbackRunId },
          message: `The requested model's usage limit is reached; the same request was sent again on ${p.modelFallbackTo}.`,
        },
      };
    }
    if (p.modelFallbackError) {
      return {
        refused: true,
        body: {
          ok: false,
          verdict: "refused",
          code: MODEL_LIMIT_CODE,
          error: `${p.error ?? "The model's usage limit is reached."} Sending it again on ${p.modelFallbackTo} failed: ${p.modelFallbackError}`,
        },
      };
    }
    return null;
  }
  if (run?.finishedAt && run.outcome === "error") {
    return {
      refused: true,
      body: {
        ok: false,
        verdict: "refused",
        ...(p?.providerFailoverError ? { code: CLAUDE_LIMIT_CODE } : {}),
        error: p?.error ?? command?.error ?? "The builder refused it.",
      },
    };
  }
  if (command && command.ok === false) {
    // Refused at the runner, the run not closed yet: the ack handler is about
    // to close it (and maybe send it again). Give it a moment.
    return null;
  }
  return null;
}

/** Poll until the builder answers or `timeoutMs` passes. Never throws. */
export async function waitForDispatchVerdict(
  userId: string,
  commandId: string,
  timeoutMs: number,
): Promise<DispatchVerdict> {
  const { getCommandById } = await import("@/db/queries/pending-commands");
  const { getOrchestrationRunById } = await import("@/db/queries/orchestration-runs");
  const deadline = Date.now() + timeoutMs;
  let started = false;
  let last: { ok?: boolean; error?: string } | null = null;
  while (Date.now() < deadline) {
    try {
      const command = await getCommandById(commandId);
      if (!command || command.userId !== userId) {
        return {
          refused: false,
          body: { verdict: "unknown", message: "The command could not be read." },
        };
      }
      const result = (command.result ?? null) as {
        ok?: boolean;
        error?: string;
        verified?: boolean;
        warning?: string;
      } | null;
      const runId = (command.payload as { runId?: string } | null)?.runId;
      const run = runId
        ? ((await getOrchestrationRunById(userId, runId).catch(() => null)) as RunView)
        : null;
      if (command.executedAt) {
        last = result;
        const settled = verdictFromRun(run, result);
        if (settled) return settled;
        if (result?.ok !== false) {
          started = true;
          return {
            refused: false,
            body: {
              verdict: "started",
              ...(result?.verified === false || result?.warning
                ? {
                    warning:
                      result?.warning ?? "The agent took the prompt but is not generating yet.",
                  }
                : {}),
            },
          };
        }
      }
    } catch {
      /* try again until the deadline */
    }
    await sleep(1000);
  }
  if (last?.ok === false) {
    return {
      refused: true,
      body: { ok: false, verdict: "refused", error: last.error ?? "The builder refused it." },
    };
  }
  return {
    refused: false,
    body: {
      verdict: started ? "started" : "pending",
      message: "The builder has not answered yet. Read statusUrl for the verdict.",
    },
  };
}
