import { and, asc, eq, sql } from "drizzle-orm";
import { sealSecret, openSecret } from "@bitbaum/ai-kit/seal";
import { byokKeyHint } from "@bitbaum/ai-kit/byok";
import {
  CUSTOM_VENDOR_ID,
  PLAN_VENDOR_ID,
  vendorById,
  type OwnKeyConfig,
  type VendorId,
} from "@/config/model-vendors";
import { buildEngineFor } from "@/config/build-engines";
import { db } from "@/db";
import { userModelKeys } from "@/db/schema/user-model-keys";

/**
 * The models a user brought — see src/db/schema/user-model-keys.ts. One row
 * per vendor, ordered into the user's own chain by `position`.
 *
 * Keys leave this module in exactly one place: `getOwnModels`, which a chat
 * turn calls to make the requests. Everything the settings screen reads goes
 * through `listOwnModels`, which has no key in it.
 */

/** "byok": what the value was sealed for; a value sealed for anything else does not open here. */
const SEAL_CONTEXT = "byok";

/**
 * The app's sealing secret, or null when this deployment has none.
 *
 * Null is a normal state, not a crash: the settings screen says "not available
 * on this server" and chat keeps running on the free chain. Without the secret
 * a key could only be stored in the clear, which this module refuses to do.
 */
export function ownModelSealSecret(): string | null {
  const secret = process.env.BYOK_SEAL_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

export type OwnModelSummary = {
  vendor: VendorId;
  model: string;
  /** "…abcd" — never more of the key than that; "no key" for a keyless endpoint. */
  keyHint: string;
  verifiedAt: Date;
  position: number;
  /** Only for `custom`: the host and the name the person gave it. */
  baseUrl: string | null;
  label: string | null;
  /** Also drives the agent CLIs in the person's private builder (config/build-engines.ts). */
  forBuilding: boolean;
  /** Also powers the person's OrangeCat bots, through Loki (lib/orangecat-model.ts). */
  forOrangecat: boolean;
  orangecatMonthlyCallLimit: number | null;
  orangecatCallsThisMonth: number;
  /** Kept, but not used by anything until it is switched back on. */
  resting: boolean;
};

/** The two columns only `custom` carries; read for no other vendor. */
function endpointOf(row: { vendor: string; baseUrl: string | null; label: string | null }) {
  return row.vendor === CUSTOM_VENDOR_ID
    ? { baseUrl: row.baseUrl, label: row.label }
    : { baseUrl: null, label: null };
}

const utcMonth = () => new Date().toISOString().slice(0, 7);

function summaryOf(row: typeof userModelKeys.$inferSelect): OwnModelSummary | null {
  if (!vendorById(row.vendor)) return null; // a vendor since removed from the closed list
  return {
    vendor: row.vendor as VendorId,
    model: row.model,
    keyHint: row.keyHint,
    verifiedAt: row.verifiedAt,
    position: row.position,
    forBuilding: row.forBuilding,
    forOrangecat: row.forOrangecat,
    orangecatMonthlyCallLimit: row.orangecatMonthlyCallLimit,
    orangecatCallsThisMonth: row.orangecatCallMonth === utcMonth() ? row.orangecatCalls : 0,
    resting: row.resting,
    ...endpointOf(row),
  };
}

async function rowsFor(userId: string) {
  const rows = await db
    .select()
    .from(userModelKeys)
    .where(eq(userModelKeys.userId, userId))
    .orderBy(asc(userModelKeys.position), asc(userModelKeys.createdAt));
  // The plan's engine key (lib/plan-engine) always walks after the person's
  // own keys, whatever order they were added in: their own keys are theirs to
  // spend first, the plan's engine time is the backstop.
  return [
    ...rows.filter((r) => r.vendor !== PLAN_VENDOR_ID),
    ...rows.filter((r) => r.vendor === PLAN_VENDOR_ID),
  ];
}

/** Every key the user brought, the resting ones too: for the settings screen only. */
export async function listKeptModels(userId: string): Promise<OwnModelSummary[]> {
  return (await rowsFor(userId)).flatMap((r) => summaryOf(r) ?? []);
}

/** What Loki may use, without the keys, in chain order. A resting key is not in it. */
export async function listOwnModels(userId: string): Promise<OwnModelSummary[]> {
  return (await listKeptModels(userId)).filter((m) => !m.resting);
}

/**
 * The user's models WITH their keys, in chain order, for the one request
 * they are needed for.
 *
 * Empty when nothing is stored or the server has no sealing secret. A value
 * that will not open (a rotated secret) is logged and skipped — a chat turn
 * must not fail because of it; the settings screen asks for the key again.
 * A resting key is never opened here, so nothing can be asked on it.
 */
export async function getOwnModels(userId: string): Promise<OwnKeyConfig[]> {
  const secret = ownModelSealSecret();
  if (!secret) return [];
  const out: OwnKeyConfig[] = [];
  for (const row of await rowsFor(userId)) {
    if (row.resting || !vendorById(row.vendor)) continue;
    // A custom row without a host cannot be called; it is skipped, not thrown.
    if (row.vendor === CUSTOM_VENDOR_ID && !row.baseUrl) continue;
    const endpoint = endpointOf(row);
    try {
      out.push({
        vendor: row.vendor as VendorId,
        model: row.model,
        apiKey: openSecret(row.sealedKey, secret, SEAL_CONTEXT),
        ...(endpoint.baseUrl ? { baseUrl: endpoint.baseUrl } : {}),
        ...(endpoint.label ? { label: endpoint.label } : {}),
      });
    } catch {
      console.error(
        `[own-model] stored ${row.vendor} key for user ${userId} did not open — secret rotated?`,
      );
    }
  }
  return out;
}

/** One vendor's stored key, for probing its models without a new paste. */
export async function getOwnModelKey(
  userId: string,
  vendor: VendorId,
): Promise<OwnKeyConfig | null> {
  return (await getOwnModels(userId)).find((c) => c.vendor === vendor) ?? null;
}

/** Store (or replace) the key for one vendor. A new vendor joins the end of the chain. */
export async function saveOwnModel(userId: string, config: OwnKeyConfig): Promise<OwnModelSummary> {
  const secret = ownModelSealSecret();
  if (!secret) throw new Error("BYOK_SEAL_SECRET is not set on this server");
  const now = new Date();
  const [{ next }] = await db
    .select({ next: sql<number>`coalesce(max(${userModelKeys.position}), -1) + 1` })
    .from(userModelKeys)
    .where(eq(userModelKeys.userId, userId));
  const custom = config.vendor === CUSTOM_VENDOR_ID;
  const values = {
    model: config.model,
    sealedKey: sealSecret(config.apiKey, secret, SEAL_CONTEXT),
    keyHint: config.apiKey ? byokKeyHint(config.apiKey) : "no key",
    verifiedAt: now,
    updatedAt: now,
    baseUrl: custom ? (config.baseUrl ?? null) : null,
    label: custom ? config.label?.trim() || null : null,
  };
  const [row] = await db
    .insert(userModelKeys)
    .values({ userId, vendor: config.vendor, position: Number(next), ...values })
    // A newly saved credential requires fresh approval for use by another app.
    .onConflictDoUpdate({
      target: [userModelKeys.userId, userModelKeys.vendor],
      set: { ...values, forOrangecat: false },
    })
    .returning();
  const summary = summaryOf(row!);
  if (!summary) throw new Error(`unknown vendor ${config.vendor}`);
  return summary;
}

/** Change only the model for one vendor, keeping its key. Null when that vendor is not stored. */
export async function setOwnModelChoice(
  userId: string,
  vendor: VendorId,
  model: string,
): Promise<OwnModelSummary | null> {
  const [row] = await db
    .update(userModelKeys)
    .set({ model, updatedAt: new Date() })
    .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor)))
    .returning();
  return row ? summaryOf(row) : null;
}

/**
 * Keep one vendor's key without using it, or use it again. Null when it is not
 * stored, or is the plan's own: that one is not the person's to spare.
 */
export async function setResting(
  userId: string,
  vendor: VendorId,
  resting: boolean,
): Promise<OwnModelSummary | null> {
  if (vendor === PLAN_VENDOR_ID) return null;
  const [row] = await db
    .update(userModelKeys)
    .set({ resting, updatedAt: new Date() })
    .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor)))
    .returning();
  return row ? summaryOf(row) : null;
}

/** Mark one vendor's key as also for building, or chat-only again. Null when
 *  that vendor is not stored or cannot drive an agent CLI (config/build-engines.ts). */
export async function setForBuilding(
  userId: string,
  vendor: VendorId,
  forBuilding: boolean,
): Promise<OwnModelSummary | null> {
  if (!buildEngineFor(vendor)) return null;
  const [row] = await db
    .update(userModelKeys)
    .set({ forBuilding, updatedAt: new Date() })
    .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor)))
    .returning();
  return row ? summaryOf(row) : null;
}

/**
 * Mark one vendor's key as also for the person's OrangeCat bots, or Loki-only
 * again. Null when that vendor is not stored, or is the person's own endpoint
 * (`custom`): a private host is not something another product's server should
 * be able to reach through Loki.
 */
export async function setForOrangecat(
  userId: string,
  vendor: VendorId,
  forOrangecat: boolean,
): Promise<OwnModelSummary | null> {
  if (vendor === CUSTOM_VENDOR_ID) return null;
  const [row] = await db
    .update(userModelKeys)
    .set({ forOrangecat, updatedAt: new Date() })
    .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor)))
    .returning();
  return row ? summaryOf(row) : null;
}

export async function setOrangecatMonthlyCallLimit(
  userId: string,
  vendor: VendorId,
  limit: number | null,
): Promise<OwnModelSummary | null> {
  if (vendor === CUSTOM_VENDOR_ID || vendor === PLAN_VENDOR_ID) return null;
  const [row] = await db
    .update(userModelKeys)
    .set({ orangecatMonthlyCallLimit: limit, updatedAt: new Date() })
    .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor)))
    .returning();
  return row ? summaryOf(row) : null;
}

function approvedOrangecatKey(userId: string, vendor: VendorId) {
  return and(
    eq(userModelKeys.userId, userId),
    eq(userModelKeys.vendor, vendor),
    eq(userModelKeys.forOrangecat, true),
    eq(userModelKeys.resting, false),
  );
}

function openOrangecatKey(row: typeof userModelKeys.$inferSelect): OwnKeyConfig | null {
  const secret = ownModelSealSecret();
  if (!secret || !vendorById(row.vendor)) return null;
  try {
    const apiKey = openSecret(row.sealedKey, secret, SEAL_CONTEXT);
    return { vendor: row.vendor as VendorId, model: row.model, apiKey };
  } catch {
    return null;
  }
}

/** Catalog discovery checks approval without using a call. */
export async function getOrangecatModelKey(
  userId: string,
  vendor: VendorId,
): Promise<OwnKeyConfig | null> {
  if (vendor === CUSTOM_VENDOR_ID || vendor === PLAN_VENDOR_ID) return null;
  const [row] = await db
    .select()
    .from(userModelKeys)
    .where(approvedOrangecatKey(userId, vendor))
    .limit(1);
  return row ? openOrangecatKey(row) : null;
}

/**
 * Reserve before dispatch. An UPDATE locks the key row and rechecks its
 * approval and cap after a concurrent writer. Count submitted attempts since
 * a timeout can occur after a provider has accepted and billed the request.
 */
export async function reserveOrangecatModelCall(
  userId: string,
  vendor: VendorId,
): Promise<{ status: "allowed"; key: OwnKeyConfig } | { status: "denied" | "limit" }> {
  if (vendor === CUSTOM_VENDOR_ID || vendor === PLAN_VENDOR_ID || !ownModelSealSecret()) {
    return { status: "denied" };
  }
  const month = utcMonth();
  const calls = sql<number>`case when ${userModelKeys.orangecatCallMonth} = ${month}
    then ${userModelKeys.orangecatCalls} else 0 end`;
  const limit = userModelKeys.orangecatMonthlyCallLimit;
  const approved = approvedOrangecatKey(userId, vendor);
  const [row] = await db
    .update(userModelKeys)
    .set({ orangecatCallMonth: month, orangecatCalls: sql`${calls} + 1` })
    .where(
      and(
        approved,
        sql`(${userModelKeys.orangecatCallMonth} is null or ${userModelKeys.orangecatCallMonth} <= ${month})`,
        sql`(${limit} is null or ${calls} < ${limit})`,
      ),
    )
    .returning();
  if (row) {
    const key = openOrangecatKey(row);
    return key ? { status: "allowed", key } : { status: "denied" };
  }
  const [stillApproved] = await db
    .select({ vendor: userModelKeys.vendor })
    .from(userModelKeys)
    .where(approved)
    .limit(1);
  return { status: stillApproved ? "limit" : "denied" };
}

/**
 * The keys this account marked for building, opened, as the agent CLIs'
 * variables — for the box script that writes a private builder's unit env
 * (scripts/write-tenant-engines.ts), and for nothing else: a chat turn never
 * reads this, and no route returns it.
 */
export async function listBuildEngineKeys(
  userId: string,
): Promise<{ env: string; value: string }[]> {
  const secret = ownModelSealSecret();
  if (!secret) return [];
  const out: { env: string; value: string }[] = [];
  for (const row of await rowsFor(userId)) {
    if (row.resting) continue;
    const engine = row.forBuilding ? buildEngineFor(row.vendor) : null;
    if (!engine) continue;
    try {
      const value = openSecret(row.sealedKey, secret, SEAL_CONTEXT);
      if (value) out.push({ env: engine.env, value });
    } catch {
      console.error(`[own-model] stored ${row.vendor} key for user ${userId} did not open`);
    }
  }
  return out;
}

/** Re-order the chain: vendors in the order given come first, any not named keep their relative order after. */
export async function reorderOwnModels(
  userId: string,
  vendors: string[],
): Promise<OwnModelSummary[]> {
  const current = await listKeptModels(userId);
  const named = vendors.filter((v) => current.some((c) => c.vendor === v));
  const rest = current.map((c) => c.vendor).filter((v) => !named.includes(v));
  const order = [...named, ...rest];
  await Promise.all(
    order.map((vendor, position) =>
      db
        .update(userModelKeys)
        .set({ position, updatedAt: new Date() })
        .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor))),
    ),
  );
  return listKeptModels(userId);
}

/** Forget one vendor's key. */
export async function deleteOwnModel(userId: string, vendor: VendorId): Promise<void> {
  await db
    .delete(userModelKeys)
    .where(and(eq(userModelKeys.userId, userId), eq(userModelKeys.vendor, vendor)));
}
