import { db } from "@/db";
import { orgs, orgMemberships } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { normalizeUsername } from "@/lib/username";

export async function getOrgMembershipCount(userId: string): Promise<number> {
  const rows = await db
    .select({ id: orgMemberships.id })
    .from(orgMemberships)
    .where(eq(orgMemberships.userId, userId));
  return rows.length;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A new user's own org, with them as owner; nothing if they already own one.
 *
 * A client's first requests arrive together and each one asks. The lock makes
 * them take turns, so the second finds the first one's org instead of making
 * another. It is one lock for everybody because the slug is chosen here too,
 * and two people called the same must not pick the same one at once.
 */
export async function createPersonalOrg(userId: string, displayName: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('loki:personal-org'))`);
    const [own] = await tx
      .select({ id: orgs.id })
      .from(orgs)
      .where(eq(orgs.ownerId, userId))
      .limit(1);
    if (own) return;

    const slug = await uniqueOrgSlug(tx, normalizeUsername(displayName) || "user");
    const [org] = await tx
      .insert(orgs)
      .values({ name: displayName, slug, ownerId: userId })
      .returning({ id: orgs.id });

    await tx.insert(orgMemberships).values({
      orgId: org.id,
      userId,
      role: "owner",
    });
  });
}

async function uniqueOrgSlug(tx: Tx, base: string): Promise<string> {
  let candidate = base;
  let suffix = 0;
  for (;;) {
    const existing = await tx.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, candidate));
    if (existing.length === 0) return candidate;
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
}

export async function getOrgsByUserId(userId: string) {
  return db
    .select({ org: orgs, role: orgMemberships.role })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgs.id, orgMemberships.orgId))
    .where(eq(orgMemberships.userId, userId));
}

export async function getOwnerOrgId(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: orgs.id })
    .from(orgs)
    .where(eq(orgs.ownerId, userId))
    .limit(1);
  return row?.id ?? null;
}

/** True when the user belongs to someone else's org (team invite), not just their personal org. */
export async function isTeamInvitee(userId: string): Promise<boolean> {
  const memberships = await db
    .select({ ownerId: orgs.ownerId })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgs.id, orgMemberships.orgId))
    .where(eq(orgMemberships.userId, userId));
  return memberships.some((row) => row.ownerId !== userId);
}
