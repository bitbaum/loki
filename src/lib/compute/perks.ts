/**
 * Subscription perks and offers as capacity (R95). A perk is what it gives,
 * when it expires, and what it costs. Expired perks are marked and are not
 * counted as capacity. Loki never spends money or redeems a perk here.
 */

export type PerkSource = "manual" | "email";
export type PerkState = "held" | "expired" | "used";

export type Perk = {
  id: string;
  provider: string;
  gives: string;
  expiresAt: string;
  cost: string;
  source: PerkSource;
  sourceDetail: string | null;
  readAt: string | null;
  state: PerkState;
};

export type PerkDraft = {
  provider: string;
  gives: string;
  expiresAt: string;
  cost: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function perkExpired(expiresAt: string, now = new Date()): boolean {
  const end = Date.parse(expiresAt);
  if (!Number.isFinite(end)) return true;
  return end < now.getTime();
}

export function perkStateOf(perk: Pick<Perk, "expiresAt" | "state">, now = new Date()): PerkState {
  if (perk.state === "used") return "used";
  return perkExpired(perk.expiresAt, now) ? "expired" : "held";
}

export function presentPerk(perk: Perk, now = new Date()): Perk {
  return { ...perk, state: perkStateOf(perk, now) };
}

/** Unused, unexpired perks count as capacity. Expired ones do not. */
export function perkCountsAsCapacity(perk: Perk, now = new Date()): boolean {
  return perkStateOf(perk, now) === "held";
}

export function parsePerkDraft(raw: unknown): PerkDraft | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Say what the perk gives." };
  const row = raw as Record<string, unknown>;
  const provider = typeof row.provider === "string" ? row.provider.trim().slice(0, 80) : "";
  const gives = typeof row.gives === "string" ? row.gives.trim().slice(0, 240) : "";
  const expiresAt = typeof row.expiresAt === "string" ? row.expiresAt.trim() : "";
  const cost = typeof row.cost === "string" ? row.cost.trim().slice(0, 80) : "";
  if (!provider) return { error: "Name the provider." };
  if (!gives) return { error: "Say what the perk gives." };
  if (!expiresAt || !Number.isFinite(Date.parse(expiresAt))) {
    return { error: "Give the expiry date." };
  }
  if (!cost) return { error: "Say what it costs, or that it is free." };
  return { provider, gives, expiresAt, cost };
}

export function formatPerkExpiry(expiresAt: string): string {
  const date = new Date(expiresAt);
  if (!Number.isFinite(date.getTime())) return "Expiry not known";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * R93: treat an unused perk as capacity. Suggest using one that expires
 * before free capacity resets; advise saving it when a free reset comes
 * sooner. Never redeem.
 */
export function perkAdvice(
  perks: readonly Perk[],
  freeResetAt: string | null,
  now = new Date(),
): string | null {
  const held = perks.filter((perk) => perkCountsAsCapacity(perk, now));
  if (held.length === 0) return null;
  const soonest = held
    .slice()
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt))[0]!;
  const reset = freeResetAt ? Date.parse(freeResetAt) : NaN;
  const expiry = Date.parse(soonest.expiresAt);
  if (Number.isFinite(reset) && reset < expiry && reset - now.getTime() < 14 * DAY_MS) {
    return `Keep ${soonest.gives} until ${formatPerkExpiry(soonest.expiresAt)}. Free capacity resets sooner. Loki will not redeem it without your yes.`;
  }
  if (expiry - now.getTime() < 14 * DAY_MS) {
    return `${soonest.gives} expires ${formatPerkExpiry(soonest.expiresAt)}. Use it before then if you need it. Loki will not redeem it without your yes.`;
  }
  return `${soonest.gives} is held until ${formatPerkExpiry(soonest.expiresAt)}. Loki will not redeem it without your yes.`;
}
