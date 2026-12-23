/**
 * Start a site review on a builder, never in an AI session (R134 item 1a).
 *
 * "Start review" used to inject a prompt into the project's AI session, and
 * that session was expected to download and run the inspection worker. A
 * later launch could close that session, and the review stayed queued. The
 * runner now starts the worker as its own process.
 */
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getExecutionAccess } from "@/lib/execution-access";
import { appUrl } from "@/lib/email";

export type ReviewRunPayload = {
  channel: "cloud" | "local";
  reviewId: string;
  endpoint: string;
  token: string;
  source: string;
};

export async function queueReviewWorker(input: {
  userId: string;
  reviewId: string;
  token: string;
}): Promise<{ commandId: string; channel: "cloud" | "local" }> {
  const access = await getExecutionAccess(input.userId).catch(() => null);
  const channel: "cloud" | "local" | null = access?.presence.cloud
    ? "cloud"
    : access?.presence.local
      ? "local"
      : null;
  if (!channel) {
    throw new Error(
      access?.cloudBuilderAllowed
        ? "The Loki Cloud runner is not answering, so the review cannot start. Try again when Compute shows the runner online."
        : "No builder is online to open the review browser. Connect a machine or wait for Loki Cloud.",
    );
  }
  const origin = appUrl().replace(/\/$/, "");
  const payload: ReviewRunPayload = {
    channel,
    reviewId: input.reviewId,
    endpoint: `${origin}/api/reviews/${input.reviewId}/worker`,
    token: input.token,
    source: `${origin}/inspection-worker.mjs`,
  };
  const commandId = await enqueuePendingCommand({
    userId: input.userId,
    type: "review_run",
    payload,
  });
  return { commandId, channel };
}
