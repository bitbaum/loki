/** Reads the owner's changes into ./live.ts. Server only. */
import { readPlanChanges, readSignupsSwitch } from "@/db/queries/owner-settings";
import { aiTimeCannotBeGiven } from "@/lib/plan-engine/key-var";
import { holdOwnerSettings, ownerSettings } from "./live";

const EVERY_MS = 60_000;
let latest = 0;

/**
 * Read now. A read that a newer one overtook is thrown away, so a slow read
 * begun before a change can never put the old answer back.
 */
export async function loadOwnerSettings(): Promise<void> {
  const mine = ++latest;
  const [signups, plans] = await Promise.all([
    // Not readable means nobody can say it is open: closed (lib/auth/signup-gate).
    readSignupsSwitch().catch(() => "unreadable" as const),
    // A price that was known stays; it never falls back to an older one.
    readPlanChanges().catch(() => ownerSettings()?.plans ?? {}),
  ]);
  if (mine !== latest) return;
  if (signups === "unreadable")
    console.error("[owner-settings] the switches could not be read: sign-ups are paused");
  holdOwnerSettings({ signups, plans, noAiTime: aiTimeCannotBeGiven() });
}

/** At start-up, before the first request (src/instrumentation.ts). */
export async function startOwnerSettings(): Promise<void> {
  await loadOwnerSettings();
  setInterval(() => void loadOwnerSettings(), EVERY_MS).unref();
}
