import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { guestJobs, machineShares, machines, users, type GuestJobRow } from "@/db/schema";
import { activeShare } from "@/db/queries/machine-shares";
import { requireNotDemo } from "@/lib/demo-guard";
import {
  GUEST_LIMITS,
  LEASE_MS,
  OPEN_STATES,
  type JobReport,
  type JobReportAnswer,
  type RunnerJob,
  type SealReport,
} from "@/lib/guest-work/contract";
import { computerSharingOpen, shareModeOf } from "@/lib/machines/shares";

/**
 * A guest's work on a computer shared with them (lib/guest-work/contract).
 *
 * Three rules hold in every query here. A person reads only jobs they sent, on
 * a share that is still theirs, or jobs on their own computer. A computer takes
 * and reports only its own account's jobs, under its own id. And both of its
 * calls look at the share again, so ending it is felt at the next one.
 */

/** Everything but the output, which is long and read one job at a time. */
const LISTED = {
  id: guestJobs.id,
  shareId: guestJobs.shareId,
  ownerUserId: guestJobs.ownerUserId,
  machineId: guestJobs.machineId,
  guestUserId: guestJobs.guestUserId,
  command: guestJobs.command,
  repo: guestJobs.repo,
  ref: guestJobs.ref,
  state: guestJobs.state,
  reason: guestJobs.reason,
  exitCode: guestJobs.exitCode,
  stopBy: guestJobs.stopBy,
  createdAt: guestJobs.createdAt,
  startedAt: guestJobs.startedAt,
  finishedAt: guestJobs.finishedAt,
};
export type ListedGuestJob = Pick<GuestJobRow, keyof typeof LISTED>;

const isActiveShare = () =>
  sql`exists (select 1 from ${machineShares} where ${machineShares.id} = ${guestJobs.shareId} and ${activeShare()})`;

/**
 * Close what can no longer go on, for one computer: a running job whose claim
 * ran out (never started again: nobody knows how far it came), and jobs that
 * wait on a share that ended. Asked before every read and claim, so no timer
 * is needed. Returns the running ones it closed, so their guest can be told.
 */
export async function closeStaleGuestJobs(
  ownerUserId: string,
  machineId: string,
): Promise<ListedGuestJob[]> {
  const here = and(eq(guestJobs.ownerUserId, ownerUserId), eq(guestJobs.machineId, machineId));
  const now = new Date();
  await db
    .update(guestJobs)
    .set({ state: "stopped", reason: "share-ended", finishedAt: now })
    .where(and(here, inArray(guestJobs.state, ["waiting", "queued"]), sql`not ${isActiveShare()}`));
  return db
    .update(guestJobs)
    .set({
      state: sql`case when ${guestJobs.stopBy} is null then 'failed' else 'stopped' end`,
      reason: sql`coalesce(${guestJobs.stopBy}, 'lost')`,
      finishedAt: now,
      lease: null,
      leaseUntil: null,
    })
    .where(and(here, eq(guestJobs.state, "running"), lt(guestJobs.leaseUntil, now)))
    .returning(LISTED);
}

type NewJob = { command: string; repo: string | null; ref: string | null };

/** The guest sends a job. It waits for the owner's yes unless the owner chose
 *  otherwise for this person. */
export async function createGuestJob(
  guestUserId: string,
  shareId: string,
  job: NewJob,
): Promise<
  { ok: true; job: ListedGuestJob } | { ok: false; why: "not-shared" | "not-ready" | "too-many" }
> {
  await requireNotDemo(guestUserId, "tenancy");
  return db.transaction(async (tx) => {
    // Held while counting, so two sends at once cannot pass the limit together.
    const [share] = await tx
      .select()
      .from(machineShares)
      .where(
        and(
          eq(machineShares.id, shareId),
          eq(machineShares.guestUserId, guestUserId),
          activeShare(),
        ),
      )
      .limit(1)
      .for("update");
    if (!share) return { ok: false as const, why: "not-shared" as const };
    const [machine] = await tx
      .select({ on: machines.guestsOnAt, seal: machines.guestSeal })
      .from(machines)
      .where(and(eq(machines.userId, share.ownerUserId), eq(machines.machineId, share.machineId)))
      .limit(1);
    if (!machine?.on || !machine.seal?.ready)
      return { ok: false as const, why: "not-ready" as const };
    const [open] = await tx
      .select({ n: count() })
      .from(guestJobs)
      .where(and(eq(guestJobs.shareId, shareId), inArray(guestJobs.state, [...OPEN_STATES])));
    if ((open?.n ?? 0) >= GUEST_LIMITS.openPerShare)
      return { ok: false as const, why: "too-many" as const };
    await tx
      .delete(guestJobs)
      .where(
        and(
          eq(guestJobs.shareId, shareId),
          lt(guestJobs.finishedAt, new Date(Date.now() - GUEST_LIMITS.keepDays * 86_400_000)),
        ),
      );
    const [row] = await tx
      .insert(guestJobs)
      .values({
        shareId,
        ownerUserId: share.ownerUserId,
        machineId: share.machineId,
        guestUserId,
        ...job,
        state: shareModeOf(share.mode) === "ask" ? "waiting" : "queued",
      })
      .returning(LISTED);
    return { ok: true as const, job: row! };
  });
}

/** The guest's own jobs on one share that is still theirs. */
export async function listGuestJobsOnShare(guestUserId: string, shareId: string) {
  return db
    .select(LISTED)
    .from(guestJobs)
    .where(
      and(eq(guestJobs.shareId, shareId), eq(guestJobs.guestUserId, guestUserId), isActiveShare()),
    )
    .orderBy(desc(guestJobs.createdAt))
    .limit(30);
}

/** What guests did and do on one of this account's own computers. */
export async function listGuestJobsOnMachine(ownerUserId: string, machineId: string) {
  return db
    .select({ ...LISTED, guestName: users.name, guestEmail: users.email })
    .from(guestJobs)
    .innerJoin(users, eq(users.id, guestJobs.guestUserId))
    .where(and(eq(guestJobs.ownerUserId, ownerUserId), eq(guestJobs.machineId, machineId)))
    .orderBy(desc(guestJobs.createdAt))
    .limit(40);
}

/** One job with its output: for its guest while it is shared, or the owner. */
export async function getGuestJobFor(userId: string, id: string): Promise<GuestJobRow | null> {
  const [row] = await db
    .select()
    .from(guestJobs)
    .where(
      and(
        eq(guestJobs.id, id),
        or(
          eq(guestJobs.ownerUserId, userId),
          and(eq(guestJobs.guestUserId, userId), isActiveShare()),
        ),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** The owner's yes or no to one waiting job. */
export async function answerGuestJob(
  ownerUserId: string,
  id: string,
  yes: boolean,
): Promise<ListedGuestJob | null> {
  const now = new Date();
  const [row] = await db
    .update(guestJobs)
    .set(yes ? { state: "queued", approvedAt: now } : { state: "refused", finishedAt: now })
    .where(
      and(
        eq(guestJobs.id, id),
        eq(guestJobs.ownerUserId, ownerUserId),
        eq(guestJobs.state, "waiting"),
        ...(yes ? [isActiveShare()] : []),
      ),
    )
    .returning(LISTED);
  return row ?? null;
}

/** Either side stops a job. One that has not begun is over at once; a running
 *  one is over when the computer says so, or when its claim runs out. */
export async function stopGuestJob(userId: string, id: string): Promise<ListedGuestJob | null> {
  const by = sql`case when ${guestJobs.ownerUserId} = ${userId} then 'owner' else 'guest' end`;
  const mine = and(
    eq(guestJobs.id, id),
    or(eq(guestJobs.ownerUserId, userId), eq(guestJobs.guestUserId, userId)),
  );
  const [ended] = await db
    .update(guestJobs)
    .set({ state: "stopped", reason: by, finishedAt: new Date() })
    .where(and(mine, inArray(guestJobs.state, ["waiting", "queued"])))
    .returning(LISTED);
  if (ended) return ended;
  const [asked] = await db
    .update(guestJobs)
    .set({ stopBy: sql`coalesce(${guestJobs.stopBy}, ${by})` })
    .where(and(mine, eq(guestJobs.state, "running")))
    .returning(LISTED);
  return asked ?? null;
}

/** How many of an owner's jobs wait for a yes, on every computer. */
export async function waitingGuestJobs(ownerUserId: string): Promise<ListedGuestJob[]> {
  return db
    .select(LISTED)
    .from(guestJobs)
    .where(
      and(eq(guestJobs.ownerUserId, ownerUserId), eq(guestJobs.state, "waiting"), isActiveShare()),
    )
    .orderBy(asc(guestJobs.createdAt))
    .limit(50);
}

/** Guests on or off for one computer; on again asks it for a new check. */
export async function setGuestsOn(
  ownerUserId: string,
  machineId: string,
  on: boolean,
): Promise<boolean> {
  const rows = await db
    .update(machines)
    .set({ guestsOnAt: on ? new Date() : null })
    .where(
      and(
        eq(machines.userId, ownerUserId),
        eq(machines.machineId, machineId),
        eq(machines.channel, "local"),
      ),
    )
    .returning({ id: machines.machineId });
  return rows.length > 0;
}

/**
 * What the computer asks before it may take work: are guests on, and since
 * when. It keeps the computer's last word about its seal at the same time.
 */
export async function noteGuestSeal(
  ownerUserId: string,
  machineId: string,
  seal: SealReport | null,
): Promise<{ guestsOnAt: Date | null } | null> {
  const mine = and(
    eq(machines.userId, ownerUserId),
    eq(machines.machineId, machineId),
    eq(machines.channel, "local"),
  );
  if (seal)
    await db
      .update(machines)
      .set({ guestSeal: seal })
      .where(and(mine, sql`${machines.guestSeal} is distinct from ${JSON.stringify(seal)}::jsonb`));
  const [row] = await db
    .select({ guestsOnAt: machines.guestsOnAt })
    .from(machines)
    .where(mine)
    .limit(1);
  return row ?? null;
}

/** The next job this computer may start now, claimed for it, or null. */
export async function claimGuestJob(
  ownerUserId: string,
  machineId: string,
  idle: boolean,
): Promise<RunnerJob | null> {
  return db.transaction(async (tx) => {
    // One asker at a time per computer: the row of the computer is the lock.
    const [machine] = await tx
      .select({ on: machines.guestsOnAt })
      .from(machines)
      .where(and(eq(machines.userId, ownerUserId), eq(machines.machineId, machineId)))
      .limit(1)
      .for("update");
    if (!machine?.on) return null;
    const here = and(eq(guestJobs.ownerUserId, ownerUserId), eq(guestJobs.machineId, machineId));
    const [busy] = await tx
      .select({ id: guestJobs.id })
      .from(guestJobs)
      .where(and(here, eq(guestJobs.state, "running")))
      .limit(1);
    if (busy) return null;
    const [next] = await tx
      .select({ id: guestJobs.id })
      .from(guestJobs)
      .innerJoin(machineShares, eq(machineShares.id, guestJobs.shareId))
      .where(
        and(
          here,
          eq(guestJobs.state, "queued"),
          activeShare(),
          // The mode as it is now, not as it was when the job was sent.
          or(
            isNotNull(guestJobs.approvedAt),
            eq(machineShares.mode, "trusted"),
            ...(idle ? [eq(machineShares.mode, "idle")] : []),
          ),
        ),
      )
      .orderBy(asc(guestJobs.createdAt))
      .limit(1)
      .for("update", { of: guestJobs, skipLocked: true });
    if (!next) return null;
    const now = new Date();
    const [row] = await tx
      .update(guestJobs)
      .set({
        state: "running",
        lease: sql`gen_random_uuid()`,
        leaseUntil: new Date(now.getTime() + LEASE_MS),
        startedAt: now,
      })
      .where(and(eq(guestJobs.id, next.id), eq(guestJobs.state, "queued")))
      .returning({
        id: guestJobs.id,
        lease: guestJobs.lease,
        command: guestJobs.command,
        repo: guestJobs.repo,
        ref: guestJobs.ref,
      });
    return row?.lease ? { ...row, lease: row.lease } : null;
  });
}

/**
 * The computer says how a job goes. Null: it does not hold this job (any more),
 * and whatever still runs there must be stopped. Output is taken only where it
 * joins what is already kept, so a report sent twice adds nothing.
 */
export async function reportGuestJob(
  ownerUserId: string,
  id: string,
  report: JobReport,
): Promise<{ answer: JobReportAnswer; finished: ListedGuestJob | null } | null> {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select({
        stopBy: guestJobs.stopBy,
        have: guestJobs.outputLength,
        shared: isActiveShare(),
        on: machines.guestsOnAt,
      })
      .from(guestJobs)
      .innerJoin(
        machines,
        and(
          eq(machines.userId, guestJobs.ownerUserId),
          eq(machines.machineId, guestJobs.machineId),
        ),
      )
      .where(
        and(
          eq(guestJobs.id, id),
          eq(guestJobs.ownerUserId, ownerUserId),
          eq(guestJobs.machineId, report.computer),
          eq(guestJobs.lease, report.lease),
          eq(guestJobs.state, "running"),
          gt(guestJobs.leaseUntil, new Date()),
        ),
      )
      .limit(1)
      .for("update", { of: guestJobs });
    if (!job) return null;
    const over = !job.shared || !job.on || !computerSharingOpen();
    const joins =
      !over &&
      report.from === job.have &&
      job.have + report.text.length <= GUEST_LIMITS.outputChars;
    const text = joins ? report.text : "";
    const have = job.have + text.length;
    const said = text
      ? { output: sql`${guestJobs.output} || ${text}::text`, outputLength: have }
      : {};
    // Its last words are not here yet: take the text first, the end after it.
    const ends = report.end && (over || report.from + report.text.length === have);
    if (!ends) {
      await tx
        .update(guestJobs)
        .set({ ...said, leaseUntil: new Date(Date.now() + LEASE_MS) })
        .where(eq(guestJobs.id, id));
      return { answer: { stop: over || job.stopBy !== null, have }, finished: null };
    }
    const stopped = report.end!.state === "stopped";
    const [row] = await tx
      .update(guestJobs)
      .set({
        ...said,
        state: report.end!.state,
        reason: stopped && over ? "share-ended" : (stopped && job.stopBy) || report.end!.reason,
        exitCode: report.end!.exitCode,
        finishedAt: new Date(),
        lease: null,
        leaseUntil: null,
      })
      .where(eq(guestJobs.id, id))
      .returning(LISTED);
    return { answer: { stop: true, have }, finished: row ?? null };
  });
}
