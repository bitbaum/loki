import { claimRunQuestion } from "@/db/queries/orchestration-runs";
import { logDebug } from "@/db/queries/debug-logs";
import { getFeedbackByRunId } from "@/db/queries/site-feedback";
import { PUSH_TAG_PREFIX } from "@/config/brand-storage";
import { notifyPerson } from "@/lib/notify/person";
import { questionNotice } from "@/lib/orchestration/question-notice";
import { pushToUser } from "@/lib/push-fanout";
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
    if (await getFeedbackByRunId(userId, runId).catch(() => null)) return;
    const n = questionNotice(run, question);
    await Promise.allSettled([
      pushToUser(userId, {
        title: n.title,
        body: n.body,
        url: n.url,
        tag: `${PUSH_TAG_PREFIX}question:${runId}`,
      }),
      notifyPerson(userId, {
        source: "runs",
        category: "results",
        text: `${n.title}\n${n.body}`,
        buttons: [[{ text: "Open the session", url: n.url }]],
        key: `run-question:${runId}:${Date.now()}`,
      }),
    ]);
  } catch (e) {
    void logDebug({
      source: "orchestration/notify-question",
      level: "warn",
      message: `could not tell the question of run ${runId}: ${redactedErrorText(e)}`,
    });
  }
}
