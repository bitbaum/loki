import { and, count, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  computeAsks,
  computeListings,
  machines,
  marketplaceConsents,
  marketplaceReports,
  users,
} from "@/db/schema";
import { controlAuditEvents } from "@/db/schema/control-audit-events";
import { requireNotDemo } from "@/lib/demo-guard";
import {
  HIDE_AFTER_MS,
  LISTINGS_PER_PERSON,
  REPORTS_PER_DAY,
  RULES_VERSION,
  type ListingInput,
  type MachineFacts,
  type Side,
} from "@/lib/compute/market";

/** One person's marketplace writes, one after the other: a limit holds under a double click. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function lockPerson(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`marketplace:${userId}`}))`);
}

/** Confirmed address, and the sides on which this person agreed to today's rules. */
export async function marketStanding(
  userId: string,
): Promise<{ emailConfirmed: boolean; agreed: Side[] }> {
  const [person, consents] = await Promise.all([
    db
      .select({ email: users.email, at: users.emailVerified })
      .from(users)
      .where(eq(users.id, userId)),
    db
      .select({ side: marketplaceConsents.side })
      .from(marketplaceConsents)
      .where(
        and(eq(marketplaceConsents.userId, userId), eq(marketplaceConsents.version, RULES_VERSION)),
      ),
  ]);
  return {
    emailConfirmed: Boolean(person[0]?.email && person[0].at),
    agreed: consents.map((c) => (c.side === "owner" ? "owner" : "guest")),
  };
}

export async function agreeToRules(userId: string, side: Side): Promise<void> {
  await db
    .insert(marketplaceConsents)
    .values({ userId, version: RULES_VERSION, side })
    .onConflictDoNothing();
}

/** What a stranger's page is built from: no address, no computer id, no computer name. */
const PUBLIC = {
  id: computeListings.id,
  title: computeListings.title,
  goodFor: computeListings.goodFor,
  maxHours: computeListings.maxHours,
  priceUnit: computeListings.priceUnit,
  priceRappen: computeListings.priceRappen,
  facts: computeListings.facts,
  reportedAt: computeListings.reportedAt,
  lastSeenAt: machines.lastSeenAt,
  ownerId: computeListings.userId,
  ownerName: users.name,
  ownerUsername: users.username,
  ownerPublic: users.profilePublic,
};
export type PublicListingRow = Awaited<ReturnType<typeof listLiveListings>>[number];

const liveListings = () =>
  db
    .select(PUBLIC)
    .from(computeListings)
    .innerJoin(
      machines,
      and(
        eq(machines.userId, computeListings.userId),
        eq(machines.machineId, computeListings.machineId),
      ),
    )
    .innerJoin(users, eq(users.id, computeListings.userId))
    .$dynamic();

const isLive = () =>
  and(
    eq(computeListings.state, "live"),
    isNull(computeListings.blockedAt),
    isNull(users.deletionScheduledAt),
    gt(machines.lastSeenAt, new Date(Date.now() - HIDE_AFTER_MS)),
    // Its owner takes guests, and it proved that it can seal their work off.
    isNotNull(machines.guestsOnAt),
    sql`${machines.guestSeal}->>'ready' = 'true'`,
  );

/** Other people's live listings; computers that are on come first. */
export async function listLiveListings(viewerId: string) {
  return liveListings()
    .where(and(isLive(), ne(computeListings.userId, viewerId)))
    .orderBy(desc(machines.lastSeenAt))
    .limit(200);
}

export async function getLiveListing(id: string): Promise<PublicListingRow | null> {
  const [row] = await liveListings()
    .where(and(isLive(), eq(computeListings.id, id)))
    .limit(1);
  return row ?? null;
}

export async function listOwnListings(userId: string) {
  return db
    .select({ listing: computeListings, computerName: machines.name })
    .from(computeListings)
    .leftJoin(
      machines,
      and(
        eq(machines.userId, computeListings.userId),
        eq(machines.machineId, computeListings.machineId),
      ),
    )
    .where(and(eq(computeListings.userId, userId), ne(computeListings.state, "deleted")))
    .orderBy(desc(computeListings.updatedAt))
    .limit(LISTINGS_PER_PERSON * 2);
}

const ownListing = (userId: string, id: string) =>
  and(
    eq(computeListings.id, id),
    eq(computeListings.userId, userId),
    ne(computeListings.state, "deleted"),
  );

export async function getOwnListing(userId: string, id: string) {
  const [row] = await db.select().from(computeListings).where(ownListing(userId, id)).limit(1);
  return row ?? null;
}

const columnsOf = (value: ListingInput) => ({
  title: value.title,
  goodFor: value.goodFor,
  maxHours: value.maxHours,
  priceUnit: value.price.unit,
  priceRappen: value.price.rappen,
  payUrl: value.payUrl,
});

type Reported = { facts: MachineFacts; reportedAt: Date };

/** A new draft. The caller has read the computer from this account's own machines. */
export async function createListing(
  userId: string,
  machineId: string,
  value: ListingInput,
  reported: Reported,
): Promise<{ id: string } | { problem: "limit" | "twice" }> {
  await requireNotDemo(userId, "tenancy");
  return db.transaction(async (tx) => {
    await lockPerson(tx, userId);
    const [have] = await tx
      .select({ n: count() })
      .from(computeListings)
      .where(and(eq(computeListings.userId, userId), ne(computeListings.state, "deleted")));
    if ((have?.n ?? 0) >= LISTINGS_PER_PERSON) return { problem: "limit" as const };
    const [row] = await tx
      .insert(computeListings)
      .values({ userId, machineId, ...columnsOf(value), ...reported })
      .onConflictDoNothing()
      .returning({ id: computeListings.id });
    return row ?? { problem: "twice" as const };
  });
}

/** Edit it in place. What was already asked for keeps its own price and page. */
export async function editListing(
  userId: string,
  id: string,
  value: ListingInput,
): Promise<boolean> {
  const rows = await db
    .update(computeListings)
    .set({ ...columnsOf(value), updatedAt: new Date() })
    .where(ownListing(userId, id))
    .returning({ id: computeListings.id });
  return rows.length > 0;
}

/** Live from now on, with what the computer says about itself today. */
export async function publishListing(
  userId: string,
  id: string,
  reported: Reported,
): Promise<boolean> {
  await requireNotDemo(userId, "tenancy");
  const rows = await db
    .update(computeListings)
    .set({ state: "live", ...reported, updatedAt: new Date() })
    .where(and(ownListing(userId, id), isNull(computeListings.blockedAt)))
    .returning({ id: computeListings.id });
  return rows.length > 0;
}

export async function pauseListing(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(computeListings)
    .set({ state: "paused", updatedAt: new Date() })
    .where(and(ownListing(userId, id), eq(computeListings.state, "live")))
    .returning({ id: computeListings.id });
  return rows.length > 0;
}

/**
 * Take it away. Refused while somebody uses the computer or may already have
 * paid; requests nobody answered are declined with it.
 */
export async function deleteListing(
  userId: string,
  id: string,
): Promise<"deleted" | "in-use" | "gone"> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: computeListings.id })
      .from(computeListings)
      .where(ownListing(userId, id))
      .for("update");
    if (!row) return "gone";
    const [busy] = await tx
      .select({ id: computeAsks.id })
      .from(computeAsks)
      .where(
        and(
          eq(computeAsks.listingId, id),
          or(
            inArray(computeAsks.state, ["accepted", "starting"]),
            and(eq(computeAsks.state, "active"), gt(computeAsks.endsAt, new Date())),
          ),
        ),
      )
      .limit(1);
    if (busy) return "in-use";
    const now = new Date();
    await tx
      .update(computeAsks)
      .set({ state: "declined", answer: "The listing was taken down.", changedAt: now })
      .where(and(eq(computeAsks.listingId, id), eq(computeAsks.state, "asked")));
    await tx
      .update(computeListings)
      .set({ state: "deleted", updatedAt: now })
      .where(eq(computeListings.id, id));
    return "deleted";
  });
}

/** Once per person and listing; a second press changes nothing. */
export async function reportListing(
  userId: string,
  listingId: string,
  reason: string,
): Promise<"saved" | "already" | "limit"> {
  await requireNotDemo(userId, "tenancy");
  return db.transaction(async (tx) => {
    await lockPerson(tx, userId);
    const [today] = await tx
      .select({ n: count() })
      .from(marketplaceReports)
      .where(
        and(
          eq(marketplaceReports.userId, userId),
          gt(marketplaceReports.createdAt, new Date(Date.now() - 86_400_000)),
        ),
      );
    if ((today?.n ?? 0) >= REPORTS_PER_DAY) return "limit";
    const rows = await tx
      .insert(marketplaceReports)
      .values({ userId, listingId, reason })
      .onConflictDoNothing()
      .returning({ id: marketplaceReports.id });
    return rows.length > 0 ? "saved" : "already";
  });
}

// ── The site owner ──────────────────────────────────────────────────────────

/** Every listing that is or was public, with the reports nobody has dealt with. */
export async function listListingsForSiteOwner() {
  const [listings, reports] = await Promise.all([
    db
      .select({
        id: computeListings.id,
        title: computeListings.title,
        goodFor: computeListings.goodFor,
        state: computeListings.state,
        priceUnit: computeListings.priceUnit,
        priceRappen: computeListings.priceRappen,
        payUrl: computeListings.payUrl,
        blockedAt: computeListings.blockedAt,
        blockedWhy: computeListings.blockedWhy,
        ownerName: users.name,
        ownerUsername: users.username,
      })
      .from(computeListings)
      .innerJoin(users, eq(users.id, computeListings.userId))
      .where(
        or(
          eq(computeListings.state, "live"),
          and(isNotNull(computeListings.blockedAt), ne(computeListings.state, "deleted")),
        ),
      )
      .orderBy(desc(computeListings.updatedAt))
      .limit(200),
    db
      .select({
        id: marketplaceReports.id,
        listingId: marketplaceReports.listingId,
        title: computeListings.title,
        reason: marketplaceReports.reason,
        createdAt: marketplaceReports.createdAt,
      })
      .from(marketplaceReports)
      .innerJoin(computeListings, eq(computeListings.id, marketplaceReports.listingId))
      .where(isNull(marketplaceReports.handledAt))
      .orderBy(desc(marketplaceReports.createdAt))
      .limit(100),
  ]);
  return { listings, reports };
}

/** Pause or allow any listing, and write down that it happened. Null: nothing changed. */
export async function setListingBlocked(
  siteOwnerId: string,
  id: string,
  why: string | null,
): Promise<{ ownerId: string; title: string } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(computeListings)
      .set({ blockedAt: why === null ? null : new Date(), blockedWhy: why })
      .where(
        and(
          eq(computeListings.id, id),
          why === null ? isNotNull(computeListings.blockedAt) : isNull(computeListings.blockedAt),
        ),
      )
      .returning({ ownerId: computeListings.userId, title: computeListings.title });
    if (!row) return null;
    await tx.insert(controlAuditEvents).values({
      userId: siteOwnerId,
      event: "owner_change",
      source: "business",
      action: "listing",
      meta: { title: row.title, to: why === null ? "allowed" : "paused" },
    });
    return row;
  });
}

export async function closeReport(id: string): Promise<boolean> {
  const rows = await db
    .update(marketplaceReports)
    .set({ handledAt: new Date() })
    .where(and(eq(marketplaceReports.id, id), isNull(marketplaceReports.handledAt)))
    .returning({ id: marketplaceReports.id });
  return rows.length > 0;
}
