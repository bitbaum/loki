import { and, count, desc, eq, exists, gt, inArray, isNull, lt, lte, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { computeAsks, computeListings, machineShares, users } from "@/db/schema";
import { endMachineShare, grantMachineShare } from "@/db/queries/machine-shares";
import { lockPerson } from "@/db/queries/compute-listings";
import { requireNotDemo } from "@/lib/demo-guard";
import {
  ASKS_PER_DAY,
  OPEN_ASKS_PER_PERSON,
  STUCK_START_MS,
  lengthAllowed,
  priceUnitOf,
  totalRappen,
  type Price,
} from "@/lib/compute/market";

export type AskRow = typeof computeAsks.$inferSelect;

const guests = alias(users, "guests");
const owners = alias(users, "owners");

/** Both sides' requests of one account, newest first, with the names to show. */
export async function listAsks(userId: string) {
  return db
    .select({
      ask: computeAsks,
      guestName: guests.name,
      guestUsername: guests.username,
      ownerName: owners.name,
      ownerUsername: owners.username,
      shareRevokedAt: machineShares.revokedAt,
    })
    .from(computeAsks)
    .innerJoin(guests, eq(guests.id, computeAsks.guestUserId))
    .innerJoin(owners, eq(owners.id, computeAsks.ownerUserId))
    .leftJoin(machineShares, eq(machineShares.id, computeAsks.shareId))
    .where(or(eq(computeAsks.ownerUserId, userId), eq(computeAsks.guestUserId, userId)))
    .orderBy(desc(computeAsks.createdAt))
    .limit(100);
}

const OPEN = ["asked", "accepted", "starting", "active"];

/** Ask to use a computer, at the price the person saw. */
export async function askForListing(
  guestId: string,
  listingId: string,
  input: { hours: number; note: string | null; seen: Price },
): Promise<{ ok: true; ask: AskRow } | { ok: false; status: number; why: string }> {
  await requireNotDemo(guestId, "tenancy");
  const no = (status: number, why: string) => ({ ok: false, status, why }) as const;
  return db.transaction(async (tx) => {
    await lockPerson(tx, guestId);
    const [listing] = await tx
      .select()
      .from(computeListings)
      .where(
        and(
          eq(computeListings.id, listingId),
          eq(computeListings.state, "live"),
          isNull(computeListings.blockedAt),
        ),
      )
      .for("update");
    if (!listing) return no(404, "This computer is not on offer any more.");
    if (listing.userId === guestId) return no(400, "This is your own computer.");
    const price: Price = {
      unit: priceUnitOf(listing.priceUnit),
      rappen: listing.priceRappen,
    };
    if (price.unit !== input.seen.unit || price.rappen !== input.seen.rappen)
      return no(409, "The price changed meanwhile. Look at it again, then ask.");
    if (!lengthAllowed(price, input.hours, listing.maxHours))
      return no(400, "Choose a length from the list.");

    // A time that is up, or an access ended elsewhere, no longer counts as open.
    await tx
      .update(computeAsks)
      .set({ state: "ended", changedAt: new Date() })
      .where(
        and(
          eq(computeAsks.guestUserId, guestId),
          eq(computeAsks.state, "active"),
          or(
            lte(computeAsks.endsAt, new Date()),
            exists(
              tx
                .select({ id: machineShares.id })
                .from(machineShares)
                .where(
                  and(
                    eq(machineShares.id, computeAsks.shareId),
                    lte(machineShares.revokedAt, new Date()),
                  ),
                ),
            ),
          ),
        ),
      );
    const mine = eq(computeAsks.guestUserId, guestId);
    const [open] = await tx
      .select({ n: count() })
      .from(computeAsks)
      .where(and(mine, inArray(computeAsks.state, OPEN)));
    if ((open?.n ?? 0) >= OPEN_ASKS_PER_PERSON)
      return no(
        429,
        `You can have ${OPEN_ASKS_PER_PERSON} requests at a time. Withdraw one first.`,
      );
    const [today] = await tx
      .select({ n: count() })
      .from(computeAsks)
      .where(and(mine, gt(computeAsks.createdAt, new Date(Date.now() - 86_400_000))));
    if ((today?.n ?? 0) >= ASKS_PER_DAY)
      return no(429, "That is enough requests for one day. Try again tomorrow.");

    const [ask] = await tx
      .insert(computeAsks)
      .values({
        listingId,
        ownerUserId: listing.userId,
        guestUserId: guestId,
        machineId: listing.machineId,
        title: listing.title,
        hours: input.hours,
        note: input.note,
        priceUnit: price.unit,
        priceRappen: price.rappen,
        totalRappen: totalRappen(price, input.hours),
        payUrl: price.unit === "free" ? null : listing.payUrl,
      })
      .onConflictDoNothing()
      .returning();
    return ask ? { ok: true, ask } : no(409, "You already asked for this computer.");
  });
}

/** The computer a request to this owner is about. */
export async function askedComputer(ownerId: string, id: string): Promise<string | null> {
  const [row] = await db
    .select({ machineId: computeAsks.machineId })
    .from(computeAsks)
    .where(and(eq(computeAsks.id, id), eq(computeAsks.ownerUserId, ownerId)))
    .limit(1);
  return row?.machineId ?? null;
}

/** The listing still stands: not deleted, and not paused by the site owner. */
const listingStands = () =>
  exists(
    db
      .select({ id: computeListings.id })
      .from(computeListings)
      .where(
        and(
          eq(computeListings.id, computeAsks.listingId),
          ne(computeListings.state, "deleted"),
          isNull(computeListings.blockedAt),
        ),
      ),
  );

/** Yes to a priced request: the person is now told what to pay and where. */
export async function acceptPricedAsk(ownerId: string, id: string): Promise<AskRow | null> {
  const [row] = await db
    .update(computeAsks)
    .set({ state: "accepted", changedAt: new Date() })
    .where(
      and(
        eq(computeAsks.id, id),
        eq(computeAsks.ownerUserId, ownerId),
        eq(computeAsks.state, "asked"),
        ne(computeAsks.priceUnit, "free"),
        listingStands(),
      ),
    )
    .returning();
  return row ?? null;
}

/**
 * Give access: a free request at once, a priced one when its owner says the
 * payment arrived. One caller claims the request, makes the share and then
 * marks it active, so two presses make one share. A caller that died half-way
 * leaves "starting", which can be claimed again after two minutes; a share it
 * may have left behind ends by itself.
 */
export async function startAsk(
  ownerId: string,
  id: string,
  kind: "free" | "paid",
): Promise<AskRow | null> {
  const from = kind === "free" ? "asked" : "accepted";
  const now = new Date();
  const [claimed] = await db
    .update(computeAsks)
    .set({ state: "starting", changedAt: now })
    .where(
      and(
        eq(computeAsks.id, id),
        eq(computeAsks.ownerUserId, ownerId),
        kind === "free" ? eq(computeAsks.priceUnit, "free") : ne(computeAsks.priceUnit, "free"),
        or(
          eq(computeAsks.state, from),
          and(
            eq(computeAsks.state, "starting"),
            lt(computeAsks.changedAt, new Date(now.getTime() - STUCK_START_MS)),
          ),
        ),
        listingStands(),
      ),
    )
    .returning();
  if (!claimed) return null;

  const endsAt = new Date(now.getTime() + claimed.hours * 3_600_000);
  const stillMine = and(
    eq(computeAsks.id, id),
    eq(computeAsks.state, "starting"),
    eq(computeAsks.changedAt, now),
  );
  const share = await grantMachineShare({
    ownerUserId: ownerId,
    machineId: claimed.machineId,
    guestUserId: claimed.guestUserId,
    mode: "idle",
    expiresAt: endsAt,
  }).catch(() => null);
  if (!share) {
    await db.update(computeAsks).set({ state: from }).where(stillMine);
    return null;
  }
  const [active] = await db
    .update(computeAsks)
    .set({ state: "active", shareId: share.id, endsAt, changedAt: new Date() })
    .where(stillMine)
    .returning();
  if (!active) await endMachineShare(ownerId, share.id);
  return active ?? null;
}

/** The owner says no, also after yes when no payment came. */
export async function declineAsk(
  ownerId: string,
  id: string,
  answer: string | null,
): Promise<AskRow | null> {
  const [row] = await db
    .update(computeAsks)
    .set({ state: "declined", answer, changedAt: new Date() })
    .where(
      and(
        eq(computeAsks.id, id),
        eq(computeAsks.ownerUserId, ownerId),
        inArray(computeAsks.state, ["asked", "accepted"]),
      ),
    )
    .returning();
  return row ?? null;
}

export async function withdrawAsk(guestId: string, id: string): Promise<AskRow | null> {
  const [row] = await db
    .update(computeAsks)
    .set({ state: "withdrawn", changedAt: new Date() })
    .where(
      and(
        eq(computeAsks.id, id),
        eq(computeAsks.guestUserId, guestId),
        inArray(computeAsks.state, ["asked", "accepted"]),
      ),
    )
    .returning();
  return row ?? null;
}

/** Either side ends it. The access goes first, so a failure never leaves it open unseen. */
export async function endAsk(userId: string, id: string): Promise<AskRow | null> {
  const active = and(
    eq(computeAsks.id, id),
    or(eq(computeAsks.ownerUserId, userId), eq(computeAsks.guestUserId, userId)),
    eq(computeAsks.state, "active"),
  );
  const [row] = await db.select().from(computeAsks).where(active).limit(1);
  if (!row) return null;
  if (row.shareId) await endMachineShare(userId, row.shareId);
  const [ended] = await db
    .update(computeAsks)
    .set({ state: "ended", changedAt: new Date() })
    .where(active)
    .returning();
  return ended ?? null;
}
