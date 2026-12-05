import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  buildRequests,
  orchestrationRuns,
  users,
  type BuildRequest,
  type BuildRequestLook,
} from "@/db/schema";
import {
  BUILD_REQUESTS,
  buildRequestSourcesOf,
  type BuildRequestStatus,
} from "@/config/build-requests";

/**
 * File a new account's build for the operator (config/build-requests). The
 * brief's request id makes a repeat — a double tap, a retry after a network
 * blip — return the request already filed, never a second one.
 */
export async function fileBuildRequest(input: {
  userId: string;
  requestId: string;
  website: string;
  brief: Record<string, unknown>;
  look: BuildRequestLook | null;
}): Promise<{ row: BuildRequest; fresh: boolean }> {
  const [inserted] = await db
    .insert(buildRequests)
    .values(input)
    .onConflictDoNothing({ target: [buildRequests.userId, buildRequests.requestId] })
    .returning();
  if (inserted) return { row: inserted, fresh: true };
  const [existing] = await db
    .select()
    .from(buildRequests)
    .where(
      and(eq(buildRequests.userId, input.userId), eq(buildRequests.requestId, input.requestId)),
    )
    .limit(1);
  return { row: existing!, fresh: false };
}

/** One request, only for the account that filed it. */
export async function getOwnBuildRequest(userId: string, id: string): Promise<BuildRequest | null> {
  const [row] = await db
    .select()
    .from(buildRequests)
    .where(and(eq(buildRequests.id, id), eq(buildRequests.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function getBuildRequest(id: string): Promise<BuildRequest | null> {
  const [row] = await db.select().from(buildRequests).where(eq(buildRequests.id, id)).limit(1);
  return row ?? null;
}

export type BuildRequestListItem = BuildRequest & { email: string | null };

/** What the operator decides on: waiting first, then the latest decided ones. */
export async function listBuildRequests(): Promise<BuildRequestListItem[]> {
  const rows = await db
    .select({ request: buildRequests, email: users.email })
    .from(buildRequests)
    .innerJoin(users, eq(users.id, buildRequests.userId))
    .orderBy(desc(buildRequests.createdAt))
    .limit(BUILD_REQUESTS.listLimit);
  const items = rows.map((r) => ({ ...r.request, email: r.email }));
  return [
    ...items.filter((r) => r.status === "waiting"),
    ...items.filter((r) => r.status !== "waiting"),
  ];
}

/**
 * Move a request along config/build-requests' transitions, from any status the
 * table allows into `to`. Exactly one caller wins: two taps on Approve must
 * not start two builds, an Approve racing a Decline must not do both, and a
 * page load racing the cron must not settle one request twice. Null when the
 * request was not in a status that may move to `to`.
 */
async function moveBuildRequest(
  id: string,
  to: BuildRequestStatus,
  set: Partial<Pick<BuildRequest, "note" | "decidedAt">>,
): Promise<BuildRequest | null> {
  const [row] = await db
    .update(buildRequests)
    .set({ status: to, ...set })
    .where(and(eq(buildRequests.id, id), inArray(buildRequests.status, buildRequestSourcesOf(to))))
    .returning();
  return row ?? null;
}

/** Take a waiting request for a decision. Null when it was not waiting. */
export function claimBuildRequest(
  id: string,
  to: "building" | "declined",
  note: string | null,
): Promise<BuildRequest | null> {
  return moveBuildRequest(id, to, { note, decidedAt: new Date() });
}

/** An approval whose build could not start goes back to waiting, untouched. */
export async function reopenBuildRequest(id: string): Promise<void> {
  await moveBuildRequest(id, "waiting", { note: null, decidedAt: null });
}

/**
 * The verdict on a building request. `decidedAt` stays: it is when the work
 * began, and the stale clock reads it. `note` carries why, for `failed`.
 */
export function settleBuildRequest(
  id: string,
  to: "ready" | "failed",
  note: string | null,
): Promise<BuildRequest | null> {
  return moveBuildRequest(id, to, { note });
}

/** Requests still building, oldest first — what the hourly sweep looks at. */
export async function listBuildingRequests(): Promise<BuildRequest[]> {
  return db
    .select()
    .from(buildRequests)
    .where(eq(buildRequests.status, "building"))
    .orderBy(buildRequests.decidedAt);
}

/** The agent runs on a project since a moment: what a build's verdict reads. */
export async function listProjectRunsSince(
  projectId: string,
  since: Date,
): Promise<{ startedAt: Date; finishedAt: Date | null; outcome: string | null }[]> {
  return db
    .select({
      startedAt: orchestrationRuns.startedAt,
      finishedAt: orchestrationRuns.finishedAt,
      outcome: orchestrationRuns.outcome,
    })
    .from(orchestrationRuns)
    .where(and(eq(orchestrationRuns.projectId, projectId), gte(orchestrationRuns.startedAt, since)))
    .orderBy(orchestrationRuns.startedAt);
}

/** Where the approved build lives, once it exists. */
export async function recordBuildRequestPreview(
  id: string,
  preview: { projectId: string | null; previewUrl: string | null; accessCode: string | null },
): Promise<void> {
  await db.update(buildRequests).set(preview).where(eq(buildRequests.id, id));
}
