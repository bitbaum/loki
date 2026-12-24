import type { SessionIndexRow } from "@/lib/session-index-load";

/** A tab the machine has open that the session index has not read yet. */
export function startingRow(
  where: "cloud" | "machine",
  tab: string,
  place?: { folder?: string | null; branch?: string | null },
): SessionIndexRow {
  return {
    id: `starting:${where}:${tab}`,
    tab,
    projectKey: tab,
    machine: where === "machine" ? "local" : "cloud",
    folder: place?.folder ?? null,
    branch: place?.branch ?? null,
    provider: null,
    origin: "loki_pty",
    liveness: "live_pty",
    state: "queued",
    waitingReason: null,
    title: null,
    model: null,
    effort: null,
    runId: null,
    sessionId: null,
    lastActivityAt: null,
    lastOutputAt: null,
    children: null,
    heavyLockSince: null,
    heavyLockWaitSince: null,
    keptOpen: null,
    providerAuth: "unknown",
    openUrl: null,
  };
}
