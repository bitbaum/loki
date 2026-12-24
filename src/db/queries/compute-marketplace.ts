import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { cloudOfferPrices, computeOffers, computePerks, computeRequests, users } from "@/db/schema";
import { controlAuditEvents } from "@/db/schema/control-audit-events";
import { presentPerk, type Perk, type PerkDraft, type PerkSource } from "@/lib/compute/perks";

const SETTINGS_PROVIDER = "__settings__";

function missingTable(error: unknown): boolean {
  const code =
    (error as { code?: string; cause?: { code?: string } }).cause?.code ??
    (error as { code?: string }).code;
  return code === "42P01";
}

export type OfferView = {
  id: string;
  machine: string;
  owner: string;
  kind: string;
  price: string | null;
  state: "draft" | "live" | "paused";
  consent: boolean;
};

function asOfferState(value: string): OfferView["state"] {
  if (value === "live" || value === "paused") return value;
  return "draft";
}

export async function listOffers(userId: string): Promise<OfferView[]> {
  try {
    const rows = await db
      .select()
      .from(computeOffers)
      .where(eq(computeOffers.userId, userId))
      .orderBy(desc(computeOffers.updatedAt));
    return rows.map((row) => ({
      id: row.id,
      machine: row.machine,
      owner: row.owner,
      kind: row.kind,
      price: row.price,
      state: asOfferState(row.state),
      consent: row.consent,
    }));
  } catch (error) {
    if (missingTable(error)) return [];
    throw error;
  }
}

export async function saveOfferDraft(
  userId: string,
  input: { machine: string; owner: string; kind: string; consent: boolean },
): Promise<OfferView | { error: string }> {
  try {
    const [row] = await db
      .insert(computeOffers)
      .values({
        userId,
        machine: input.machine.slice(0, 120),
        owner: input.owner.slice(0, 120),
        kind: input.kind.slice(0, 40),
        price: null,
        state: "draft",
        consent: input.consent,
      })
      .returning();
    if (!row) return { error: "The draft could not be saved." };
    return {
      id: row.id,
      machine: row.machine,
      owner: row.owner,
      kind: row.kind,
      price: row.price,
      state: asOfferState(row.state),
      consent: row.consent,
    };
  } catch (error) {
    if (missingTable(error)) {
      return { error: "Drafts cannot be saved until this Loki's database is updated." };
    }
    throw error;
  }
}

/** Ask for room on Loki Cloud. One open request per person and offer. */
export async function saveCloudRequest(
  userId: string,
  input: { offer: string; note: string | null; priceWords: string | null },
): Promise<{ id: string; again: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`marketplace:${userId}`}))`);
    const [open] = await tx
      .select({ id: computeRequests.id })
      .from(computeRequests)
      .where(
        and(
          eq(computeRequests.userId, userId),
          eq(computeRequests.kind, input.offer),
          eq(computeRequests.state, "open"),
        ),
      )
      .limit(1);
    if (open) return { id: open.id, again: true };
    const [row] = await tx
      .insert(computeRequests)
      .values({ userId, kind: input.offer, note: input.note, priceWords: input.priceWords })
      .returning({ id: computeRequests.id });
    return { id: row!.id, again: false };
  });
}

export async function listOwnCloudRequests(userId: string) {
  return db
    .select()
    .from(computeRequests)
    .where(eq(computeRequests.userId, userId))
    .orderBy(desc(computeRequests.createdAt))
    .limit(20);
}

/** For the site owner: what waits for an answer, then what was answered. */
export async function listCloudRequests() {
  return db
    .select({ request: computeRequests, name: users.name, email: users.email })
    .from(computeRequests)
    .innerJoin(users, eq(users.id, computeRequests.userId))
    .orderBy(sql`(${computeRequests.state} = 'open') desc`, desc(computeRequests.createdAt))
    .limit(100);
}

/** Answered once: a second press finds nothing open. */
export async function answerCloudRequest(
  id: string,
  state: "accepted" | "declined",
  answer: string,
): Promise<{ userId: string; offer: string } | null> {
  const [row] = await db
    .update(computeRequests)
    .set({ state, answer, answeredAt: new Date() })
    .where(and(eq(computeRequests.id, id), eq(computeRequests.state, "open")))
    .returning({ userId: computeRequests.userId, offer: computeRequests.kind });
  return row ?? null;
}

export type CloudPrice = { unit: "hour" | "day" | "month"; rappen: number };

export async function readCloudPrices(): Promise<Map<string, CloudPrice>> {
  const rows = await db.select().from(cloudOfferPrices);
  return new Map(
    rows.map((r) => [
      r.offer,
      {
        unit: r.priceUnit === "hour" || r.priceUnit === "day" ? r.priceUnit : "month",
        rappen: r.priceRappen,
      },
    ]),
  );
}

/** Set or clear the price of one offer, and write down what it was. */
export async function saveCloudPrice(
  siteOwnerId: string,
  offer: string,
  price: CloudPrice | null,
  words: { title: string; from: string; to: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    if (price) {
      const change = {
        priceUnit: price.unit,
        priceRappen: price.rappen,
        changedBy: siteOwnerId,
        changedAt: new Date(),
      };
      await tx
        .insert(cloudOfferPrices)
        .values({ offer, ...change })
        .onConflictDoUpdate({ target: cloudOfferPrices.offer, set: change });
    } else {
      await tx.delete(cloudOfferPrices).where(eq(cloudOfferPrices.offer, offer));
    }
    await tx.insert(controlAuditEvents).values({
      userId: siteOwnerId,
      event: "owner_change",
      source: "business",
      action: "cloud_price",
      meta: words,
    });
  });
}

function rowToPerk(row: typeof computePerks.$inferSelect): Perk {
  return presentPerk({
    id: row.id,
    provider: row.provider,
    gives: row.gives,
    expiresAt: row.expiresAt.toISOString(),
    cost: row.cost,
    source: row.source === "email" ? "email" : "manual",
    sourceDetail: row.sourceDetail,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    state: row.state === "used" ? "used" : "held",
  });
}

export async function listPerks(userId: string): Promise<{ perks: Perk[]; emailOptIn: boolean }> {
  try {
    const rows = await db
      .select()
      .from(computePerks)
      .where(eq(computePerks.userId, userId))
      .orderBy(computePerks.expiresAt);
    const emailOptIn = rows.some((row) => row.emailOptIn);
    const perks = rows.filter((row) => row.provider !== SETTINGS_PROVIDER).map(rowToPerk);
    return { perks, emailOptIn };
  } catch (error) {
    if (missingTable(error)) return { perks: [], emailOptIn: false };
    throw error;
  }
}

export async function addPerk(userId: string, draft: PerkDraft): Promise<Perk | { error: string }> {
  try {
    const [row] = await db
      .insert(computePerks)
      .values({
        userId,
        provider: draft.provider,
        gives: draft.gives,
        expiresAt: new Date(draft.expiresAt),
        cost: draft.cost,
        source: "manual" satisfies PerkSource,
        sourceDetail: "Added by hand",
        readAt: new Date(),
        state: "held",
      })
      .returning();
    if (!row) return { error: "The perk could not be saved." };
    return rowToPerk(row);
  } catch (error) {
    if (missingTable(error)) {
      return { error: "Perks cannot be saved until this Loki's database is updated." };
    }
    throw error;
  }
}

export async function setPerkEmailOptIn(userId: string, optIn: boolean): Promise<boolean> {
  try {
    const existing = await db
      .select({ id: computePerks.id })
      .from(computePerks)
      .where(and(eq(computePerks.userId, userId), eq(computePerks.provider, SETTINGS_PROVIDER)));
    if (existing[0]) {
      await db
        .update(computePerks)
        .set({ emailOptIn: optIn })
        .where(eq(computePerks.id, existing[0].id));
    } else {
      await db.insert(computePerks).values({
        userId,
        provider: SETTINGS_PROVIDER,
        gives: "Look in mail for perks",
        expiresAt: new Date("2099-01-01T00:00:00Z"),
        cost: "Free",
        source: "manual",
        emailOptIn: optIn,
        state: "held",
      });
    }
    if (optIn) {
      await db
        .update(computePerks)
        .set({ emailOptIn: true })
        .where(eq(computePerks.userId, userId));
    }
    return optIn;
  } catch (error) {
    if (missingTable(error)) return false;
    throw error;
  }
}
