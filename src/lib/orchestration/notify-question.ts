import { claimRunQuestion, forgetRunQuestion, isRunAsking } from "@/db/queries/run-question";
import { logDebug } from "@/db/queries/debug-logs";
import { getFeedbackByRunId } from "@/db/queries/site-feedback";
import { tellPerson } from "@/lib/notify/tell-person";
import { tellOrangeCatAboutRun } from "@/lib/integrations/orangecat-run-update";
import { questionNotice } from "@/lib/orchestration/question-notice";
import { redactedErrorText } from "@/lib/secret-redact";

/**
 * Tell the person that a run has stopped to ask them something. The runner
 * reports it on every beat; the run remembers which question was told, so a
 * question is one message, and the next one is news again. A run that works
 * on a feedback item is told by its own row (feedback/notify-needs-you).
 *
 * Never throws: called without waiting from the runner's heartbeat.
 */
export async function notifyRunQuestion(
  runId: string,
  userId: string,
  question: string | null,
): Promise<void> {
  try {
    const run = await claimRunQuestion(runId, userId, question ?? "");
    if (!run) return;
    void tellOrangeCatAboutRun(run, "needs_you", {
      question: question ?? "It wants permission to run a tool.",
      stillTrue: () => isRunAsking(runId, userId, true),
    });
    if (await getFeedbackByRunId(userId, runId).catch(() => null)) return;
    const n = questionNotice(run, question);
    await tellPerson(
      userId,
      "runs",
      `question:${runId}`,
      { ...n, buttons: [[{ text: "Open the session", url: n.url }]] },
      // The next question of the same run is news again.
      { key: `run-question:${runId}:${Date.now()}` },
    );
  } catch (e) {
    void logDebug({
      source: "orchestration/notify-question",
      level: "warn",
      message: `could not tell the question of run ${runId}: ${redactedErrorText(e)}`,
    });
  }
}

/**
 * The run works again after a question: an app that was told "needs you" is
 * told so, or it would say that until the run ended. The person who answered
 * knows. Never throws, for the same reason.
 */
export async function notifyRunAnswered(runId: string, userId: string): Promise<void> {
  try {
    const run = await forgetRunQuestion(runId, userId);
    if (!run) return;
    void tellOrangeCatAboutRun(run, "working", {
      stillTrue: () => isRunAsking(runId, userId, false),
    });
  } catch (e) {
    console.error("[runs] forgetting an answered question failed:", redactedErrorText(e));
  }
}
