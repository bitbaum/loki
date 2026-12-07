/**
 * Who can never open the private zone (people, money, memory, approvals),
 * whatever the PIN (Skif DLE-24 B1, decided with S4 on 2026-12-07):
 *
 * - "token": a browser session opened with an agent's `ck_` token. Agents can
 *   be prompt-injected; a token-opened session that could set or enter a PIN
 *   would lock the person out of their own zone.
 * - "demo": the public demo account. Its credentials are public, so a PIN on
 *   it would be anyone's to set, and anyone's to lock the next visitor out.
 *
 * A person signed in as themselves is open while no PIN is set and asked for
 * the PIN once one is. That is the no-friction rule: no forced PIN setup.
 *
 * Pure and request-free so the rule is tested without a server
 * (scripts/test/private-zone-block.ts); lib/private-zone.ts feeds it.
 */
export type PrivateZoneBlock = "token" | "demo" | null;

export const PRIVATE_ZONE_CLOSED_CODE = "private-zone-closed";

export const PRIVATE_ZONE_CLOSED_MESSAGE: Record<Exclude<PrivateZoneBlock, null>, string> = {
  token: "A session opened with an agent token cannot open the private zone. Sign in as yourself.",
  demo: "The private zone stays closed in the demo.",
};

export function privateZoneBlockFor(caller: {
  isDemo: boolean;
  viaToken: boolean;
}): PrivateZoneBlock {
  if (caller.viaToken) return "token";
  if (caller.isDemo) return "demo";
  return null;
}
