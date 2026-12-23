import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { computeOffers, computePerks, computeRequests } from "@/db/schema";
import { presentPerk, type Perk, type PerkDraft, type PerkSource } from "@/lib/compute/perks";
import { listingStateAfterSave, marketplaceOpen } from "@/lib/compute/marketplace-flags";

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
  const state = listingStateAfterSave(marketplaceOpen(), "draft");
  try {
    const [row] = await db
      .insert(computeOffers)
      .values({
        userId,
        machine: input.machine.slice(0, 120),
        owner: input.owner.slice(0, 120),
        kind: input.kind.slice(0, 40),
        price: null,
        state,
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

export async function saveRequest(
  userId: string,
  input: { kind: string; note: string | null },
): Promise<{ id: string } | { error: string }> {
  try {
    const [row] = await db
      .insert(computeRequests)
      .values({
        userId,
        kind: input.kind.slice(0, 40),
        note: input.note,
        state: "open",
      })
      .returning({ id: computeRequests.id });
    if (!row) return { error: "The request could not be saved." };
    return { id: row.id };
  } catch (error) {
    if (missingTable(error)) return { id: "unsaved" };
    throw error;
  }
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
        gives: "Look in provider emails for perks",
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
