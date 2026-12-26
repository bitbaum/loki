/**
 * Start a site review on a builder, never in an AI session (R134 item 1a).
 *
 * "Start review" used to inject a prompt into the project's AI session, and
 * that session was expected to download and run the inspection worker. A
 * later launch could close that session, and the review stayed queued. The
 * runner now starts the worker as its own process.
 */
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { siteReviews, type SiteReview } from "@/db/schema/site-reviews";
import { addReviewEvent, reviewTokenHash, updateSiteReview } from "@/db/queries/site-reviews";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getExecutionAccess } from "@/lib/execution-access";
import { appUrl } from "@/lib/email";
import { REVIEW_LIMITS } from "./contract";
import { reviewWasCutOff } from "./wait-reason";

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
        ? "Loki Cloud is not answering, so the review cannot start. Try again when Compute shows the runner online."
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

/**
 * Go on with a review whose browser is gone, when somebody looks at it: a new
 * browser with a ticket of its own, which leaves out the pages already done.
 * Two people looking at once start one. Returns the review as it is now.
 */
export async function continueCutOffReview(row: SiteReview): Promise<SiteReview> {
  if (!row.heartbeatAt || !reviewWasCutOff(row, Date.now(), REVIEW_LIMITS.lifetimeMs)) return row;
  const token = randomBytes(32).toString("base64url");
  const [taken] = await db
    .update(siteReviews)
    .set({
      status: "queued",
      workerState: "starting",
      workerId: null,
      heartbeatAt: null,
      tokenHash: reviewTokenHash(token),
    })
    .where(
      and(
        eq(siteReviews.id, row.id),
        eq(siteReviews.status, "running"),
        eq(siteReviews.tokenHash, row.tokenHash),
      ),
    )
    .returning();
  if (!taken) return row;
  try {
    await queueReviewWorker({ userId: row.userId, reviewId: row.id, token });
    await addReviewEvent(taken, {
      kind: "observation",
      text: "The review browser was interrupted. Loki opens it again and goes on with the pages that are left.",
    });
    return taken;
  } catch (error) {
    console.error("[site-review:continue]", error instanceof Error ? error.message : error);
    return (await updateSiteReview(taken, { status: "failed", workerState: "failed" })) ?? taken;
  }
}
