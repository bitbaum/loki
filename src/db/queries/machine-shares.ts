import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { computeAsks, guestJobs, machineShares, machines, users } from "@/db/schema";
import { requireNotDemo } from "@/lib/demo-guard";
import {
  hashInviteToken,
  inviteExpiry,
  newInviteToken,
  normalizeInviteEmail,
} from "@/lib/project-invites";
import type { ShareMode } from "@/lib/machines/shares";

/** Not past its own end date. */
const notOver = () => or(isNull(machineShares.endsAt), gt(machineShares.endsAt, new Date()));

/** Accepted, by somebody whose account still exists, and not over: the one
 *  condition under which a guest may do anything (lib/machines/shares). */
export const activeShare = () =>
  and(
    isNotNull(machineShares.acceptedAt),
    isNotNull(machineShares.guestUserId),
    isNull(machineShares.revokedAt),
    notOver(),
  );

/** Inviting somebody is the owner's yes to guests on that computer. A computer
 *  that already takes them is not asked to check itself again. */
async function letGuestsIn(ownerUserId: string, machineId: string): Promise<void> {
  await db
    .update(machines)
    .set({ guestsOnAt: new Date() })
    .where(
      and(
        eq(machines.userId, ownerUserId),
        eq(machines.machineId, machineId),
        isNull(machines.guestsOnAt),
      ),
    );
}

/** What an account shares: only its own rows. */
export async function listSharesByOwner(ownerUserId: string) {
  const rows = await db
    .select({ share: machineShares, guestName: users.name, guestEmail: users.email })
    .from(machineShares)
    .leftJoin(users, eq(users.id, machineShares.guestUserId))
    .where(
      and(eq(machineShares.ownerUserId, ownerUserId), isNull(machineShares.revokedAt), notOver()),
    )
    .orderBy(desc(machineShares.createdAt))
    .limit(200);
  return rows.map((r) => ({ ...r.share, guestName: r.guestName, guestEmail: r.guestEmail }));
}

/** What is shared with an account. Of the computer only its name and when it
 *  was last heard from are read: nothing else can be passed on by mistake. One
 *  found on the marketplace goes by its listing's title, never its own name. */
export async function listSharesWithGuest(guestUserId: string) {
  const rows = await db
    .select({
      share: machineShares,
      machineName: sql<string | null>`coalesce(${computeAsks.title}, ${machines.name})`,
      lastSeenAt: machines.lastSeenAt,
      guestsOnAt: machines.guestsOnAt,
      seal: machines.guestSeal,
      ownerName: users.name,
    })
    .from(machineShares)
    .innerJoin(
      machines,
      and(
        eq(machines.userId, machineShares.ownerUserId),
        eq(machines.machineId, machineShares.machineId),
      ),
    )
    .innerJoin(users, eq(users.id, machineShares.ownerUserId))
    .leftJoin(computeAsks, eq(computeAsks.shareId, machineShares.id))
    .where(and(eq(machineShares.guestUserId, guestUserId), activeShare()))
    .orderBy(desc(machineShares.acceptedAt))
    .limit(100);
  return rows.map((r) => ({
    ...r.share,
    machineName: r.machineName,
    lastSeenAt: r.lastSeenAt,
    runs: r.guestsOnAt !== null && r.seal?.ready === true,
    packages: r.seal?.packages === true,
    ownerName: r.ownerName,
  }));
}

/** A new invitation; the raw token is returned once and never stored. */
export async function createMachineShare(input: {
  ownerUserId: string;
  machineId: string;
  email: string | null;
  mode: ShareMode;
}): Promise<{ token: string }> {
  await requireNotDemo(input.ownerUserId, "tenancy");
  const token = newInviteToken();
  await db.insert(machineShares).values({
    ownerUserId: input.ownerUserId,
    machineId: input.machineId,
    email: input.email ? normalizeInviteEmail(input.email) : null,
    mode: input.mode,
    tokenHash: hashInviteToken(token),
    expiresAt: inviteExpiry(new Date(), input.email === null),
  });
  await letGuestsIn(input.ownerUserId, input.machineId);
  return { token };
}

/**
 * A share both sides already agreed to somewhere else, so nobody opens a link:
 * the marketplace calls this once the owner said yes. It stops by itself at
 * `expiresAt`; null means until one side ends it. No token exists for it.
 * Returns null when the computer is not the owner's, or the guest is the owner.
 */
export async function grantMachineShare(input: {
  ownerUserId: string;
  machineId: string;
  guestUserId: string;
  mode: ShareMode;
  expiresAt: Date | null;
}): Promise<{ id: string } | null> {
  if (input.ownerUserId === input.guestUserId) return null;
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) return null;
  await requireNotDemo(input.ownerUserId, "tenancy");
  await requireNotDemo(input.guestUserId, "tenancy");
  const [own] = await db
    .select({ machineId: machines.machineId })
    .from(machines)
    .where(and(eq(machines.userId, input.ownerUserId), eq(machines.machineId, input.machineId)))
    .limit(1);
  if (!own) return null;
  const now = new Date();
  const [row] = await db
    .insert(machineShares)
    .values({
      ownerUserId: input.ownerUserId,
      machineId: input.machineId,
      email: null,
      mode: input.mode,
      // Nobody ever learns the token behind this hash.
      tokenHash: hashInviteToken(newInviteToken()),
      guestUserId: input.guestUserId,
      expiresAt: now,
      acceptedAt: now,
      endsAt: input.expiresAt,
    })
    .returning({ id: machineShares.id });
  await letGuestsIn(input.ownerUserId, input.machineId);
  return row ?? null;
}

export async function getMachineShareByToken(token: string) {
  const [row] = await db
    .select({ share: machineShares, machineName: machines.name, ownerName: users.name })
    .from(machineShares)
    .innerJoin(users, eq(users.id, machineShares.ownerUserId))
    .leftJoin(
      machines,
      and(
        eq(machines.userId, machineShares.ownerUserId),
        eq(machines.machineId, machineShares.machineId),
      ),
    )
    .where(eq(machineShares.tokenHash, hashInviteToken(token)))
    .limit(1);
  return row ?? null;
}

/** Take it, once: a second click, a second tab, a link withdrawn or expired
 *  meanwhile updates nothing, and so does the owner's own click. */
export async function acceptMachineShare(id: string, guestUserId: string): Promise<boolean> {
  await requireNotDemo(guestUserId, "tenancy");
  const rows = await db
    .update(machineShares)
    .set({ guestUserId, acceptedAt: new Date() })
    .where(
      and(
        eq(machineShares.id, id),
        ne(machineShares.ownerUserId, guestUserId),
        isNull(machineShares.acceptedAt),
        isNull(machineShares.revokedAt),
        gt(machineShares.expiresAt, new Date()),
      ),
    )
    .returning({ id: machineShares.id });
  return rows.length > 0;
}

/** Only its owner changes how it is shared. */
export async function setMachineShareMode(
  ownerUserId: string,
  id: string,
  mode: ShareMode,
): Promise<boolean> {
  // Back to asking: what waits its turn without a yes waits for one now.
  if (mode === "ask")
    await db
      .update(guestJobs)
      .set({ state: "waiting" })
      .where(
        and(
          eq(guestJobs.shareId, id),
          eq(guestJobs.ownerUserId, ownerUserId),
          eq(guestJobs.state, "queued"),
          isNull(guestJobs.approvedAt),
        ),
      );
  const rows = await db
    .update(machineShares)
    .set({ mode })
    .where(
      and(
        eq(machineShares.id, id),
        eq(machineShares.ownerUserId, ownerUserId),
        isNull(machineShares.revokedAt),
      ),
    )
    .returning({ id: machineShares.id });
  return rows.length > 0;
}

/** Either side ends it, at once and without asking the other. */
export async function endMachineShare(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(machineShares)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(machineShares.id, id),
        or(eq(machineShares.ownerUserId, userId), eq(machineShares.guestUserId, userId)),
        isNull(machineShares.revokedAt),
      ),
    )
    .returning({ id: machineShares.id });
  if (rows.length === 0) return false;
  // Its work ends with it: what has not begun now, what runs at the computer's
  // next report (db/queries/guest-jobs looks at the share again there).
  await db
    .update(guestJobs)
    .set({ state: "stopped", reason: "share-ended", finishedAt: new Date() })
    .where(and(eq(guestJobs.shareId, id), inArray(guestJobs.state, ["waiting", "queued"])));
  return true;
}
