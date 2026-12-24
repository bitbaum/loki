import { and, desc, eq, gt, isNotNull, isNull, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { machineShares, machines, users } from "@/db/schema";
import { requireNotDemo } from "@/lib/demo-guard";
import {
  hashInviteToken,
  inviteExpiry,
  newInviteToken,
  normalizeInviteEmail,
} from "@/lib/project-invites";
import type { ShareMode } from "@/lib/machines/shares";

/** What an account shares: only its own rows. */
export async function listSharesByOwner(ownerUserId: string) {
  const rows = await db
    .select({ share: machineShares, guestName: users.name, guestEmail: users.email })
    .from(machineShares)
    .leftJoin(users, eq(users.id, machineShares.guestUserId))
    .where(and(eq(machineShares.ownerUserId, ownerUserId), isNull(machineShares.revokedAt)))
    .orderBy(desc(machineShares.createdAt))
    .limit(200);
  return rows.map((r) => ({ ...r.share, guestName: r.guestName, guestEmail: r.guestEmail }));
}

/** What is shared with an account. Of the computer only its name and when it
 *  was last heard from are read: nothing else can be passed on by mistake. */
export async function listSharesWithGuest(guestUserId: string) {
  const rows = await db
    .select({
      share: machineShares,
      machineName: machines.name,
      lastSeenAt: machines.lastSeenAt,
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
    .where(
      and(
        eq(machineShares.guestUserId, guestUserId),
        isNotNull(machineShares.acceptedAt),
        isNull(machineShares.revokedAt),
      ),
    )
    .orderBy(desc(machineShares.acceptedAt))
    .limit(100);
  return rows.map((r) => ({
    ...r.share,
    machineName: r.machineName,
    lastSeenAt: r.lastSeenAt,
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
  return { token };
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
  return rows.length > 0;
}
