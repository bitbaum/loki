import { dismissActiveAlertsByType, refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import { waitingGuestJobs, type ListedGuestJob } from "@/db/queries/guest-jobs";
import { jobReasonWords, jobStateWords } from "@/config/guest-work";
import type { GuestJobState } from "@/lib/guest-work/contract";
import { pushToUser } from "@/lib/push-fanout";
import { redactedErrorText } from "@/lib/secret-redact";

/** The two things a person hears about guest work: a job waits for their yes,
 *  and a job of theirs is over. Neither may break what it reports. */
const quietly = async (what: () => Promise<void>) => {
  try {
    await what();
  } catch (e) {
    console.error("[guest-work] telling failed:", redactedErrorText(e));
  }
};

const firstLine = (command: string) => command.split("\n")[0]!.slice(0, 80);

/** One alert for all that waits, put away once nothing does. */
export const tellOwnerWaiting = (ownerUserId: string) =>
  quietly(async () => {
    const waiting = await waitingGuestJobs(ownerUserId);
    const newest = waiting.at(-1);
    if (!newest) {
      await dismissActiveAlertsByType(ownerUserId, "guest_job_waiting");
      return;
    }
    let news = false;
    const title =
      waiting.length === 1
        ? "A guest wants to run a job on your computer"
        : `${waiting.length} guest jobs wait for your yes`;
    const alert = {
      title,
      description: firstLine(newest.command),
      actionUrl: `/compute?guests=${encodeURIComponent(newest.machineId)}`,
    };
    const { created } = await refreshOrInsertActiveAlert(
      {
        userId: ownerUserId,
        type: "guest_job_waiting",
        severity: "warning",
        ...alert,
        metadata: { job: newest.id, sentAt: newest.createdAt.getTime() },
      },
      { renew: (prev) => (news = Number(prev?.sentAt ?? 0) < newest.createdAt.getTime()) },
    );
    if (created || news)
      await pushToUser(ownerUserId, {
        title,
        body: alert.description,
        url: alert.actionUrl,
        tag: "guest-job-waiting",
      });
  });

export const tellGuestFinished = (job: ListedGuestJob) =>
  quietly(async () => {
    // Stopped by the guest: nothing they do not know.
    if (job.reason === "guest") return;
    const words = jobStateWords({
      state: job.state as GuestJobState,
      reason: job.reason,
      exitCode: job.exitCode,
    });
    const title = `Your job on a shared computer: ${words}`;
    const description = [firstLine(job.command), jobReasonWords(job.reason)]
      .filter(Boolean)
      .join(". ");
    const actionUrl = `/compute?shared=${job.shareId}`;
    await refreshOrInsertActiveAlert(
      {
        userId: job.guestUserId,
        type: "guest_job_finished",
        severity: "info",
        title,
        description,
        actionUrl,
        metadata: { job: job.id },
      },
      { renew: () => true },
    );
    await pushToUser(job.guestUserId, {
      title,
      body: description,
      url: actionUrl,
      tag: `guest-job:${job.id}`,
    });
  });
