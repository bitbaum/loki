/**
 * Run a piece of work again: the same project and the same instruction, sent the
 * way every other dispatch is (POST /api/inject). Activity's "Run again" and the
 * Inbox's decision on a failed run both use it, so they cannot differ.
 *
 *   named task  → its id, so the pipeline puts the instruction together again
 *     from what the project looks like now.
 *   own words   → the whole task as it was written, never the short preview.
 *
 * Client-safe.
 */
import { postJson } from "@/lib/api/fetch";

/** What /api/inject accepts. Cut here so a long one is still sent. */
const CUSTOM_PROMPT_MAX = 4000;

export type WorkToRepeat = { projectKey: string; intent: string; task: string };

/** Own words that were never recorded cannot be sent again. */
export function canRunAgain(work: WorkToRepeat): boolean {
  return work.intent !== "custom" || work.task.trim().length > 0;
}

export type RunAgainAnswer =
  | { sent: true; commandId: string | null; runId: string | null; message: string | null }
  | { sent: false; message: string };

export async function runAgain(work: WorkToRepeat): Promise<RunAgainAnswer> {
  try {
    const res = await postJson("/api/inject", {
      tab: work.projectKey,
      ...(work.intent === "custom"
        ? { customPrompt: work.task.trim().slice(0, CUSTOM_PROMPT_MAX) }
        : { promptKey: work.intent }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      blocked?: boolean;
      reason?: string;
      commandId?: string;
      runId?: string;
      message?: string;
    };
    if (!res.ok) return { sent: false, message: body.error ?? "It was not sent. Try again." };
    // The runner answers "you are typing in this session" as a success that did
    // nothing. Saying "Sent" over that would be a lie.
    if (body.blocked) {
      return {
        sent: false,
        message:
          body.reason === "user-typing"
            ? "Not sent: you are typing in that session right now."
            : "Not sent: that session is busy. Try again in a moment.",
      };
    }
    return {
      sent: true,
      commandId: body.commandId ?? null,
      runId: body.runId ?? null,
      message: body.message ?? null,
    };
  } catch {
    return { sent: false, message: "Loki could not be reached. Try again." };
  }
}
