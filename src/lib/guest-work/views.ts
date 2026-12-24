import type { ListedGuestJob } from "@/db/queries/guest-jobs";
import { isOpenJob, type GuestJobState } from "@/lib/guest-work/contract";

/** One job as either side sees it in a list. Built field by field: no account
 *  id, no claim, and nothing of the computer. */
export type GuestJobView = {
  id: string;
  command: string;
  repo: string | null;
  ref: string | null;
  state: GuestJobState;
  reason: string | null;
  exitCode: number | null;
  stopping: boolean;
  createdAt: string;
  finishedAt: string | null;
};

export function guestJobView(job: ListedGuestJob): GuestJobView {
  return {
    id: job.id,
    command: job.command,
    repo: job.repo,
    ref: job.ref,
    state: job.state as GuestJobState,
    reason: job.reason,
    exitCode: job.exitCode,
    stopping: job.stopBy !== null && isOpenJob(job.state),
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}
