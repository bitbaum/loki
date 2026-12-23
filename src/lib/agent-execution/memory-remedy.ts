/**
 * What the runner does itself before a start waits for memory (R76): it closes
 * containers no session uses, and starts helper services again that hold much
 * swap. Only helpers Loki owns, by name; a product's app is never touched. Pure.
 */
import type { LaneHold } from "@/lib/execution-status";

export const REMEDY_EVERY_MS = 30 * 60_000;
/** A helper is started again only when it holds at least this much swap. */
export const HELPER_SWAP_MB = 256;

/** LOKI_HELPER_SERVICES, comma separated; "none" for no service at all. */
export function helperServices(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.LOKI_HELPER_SERVICES?.trim() || "loki-embed";
  return raw === "none"
    ? []
    : raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^[a-z0-9@._-]+$/i.test(s));
}

export function planRemedy(input: {
  hold: LaneHold | null;
  lastAt: number | null;
  now: number;
  helpers: ReadonlyArray<{ unit: string; swapMb: number | null }>;
}): { restart: string[] } | null {
  const { hold, lastAt, now } = input;
  if (!hold || (hold.reason !== "low-memory" && hold.reason !== "swap-full")) return null;
  if (lastAt !== null && now - lastAt < REMEDY_EVERY_MS) return null;
  return {
    restart: input.helpers.filter((h) => (h.swapMb ?? 0) >= HELPER_SWAP_MB).map((h) => h.unit),
  };
}

export type MemoryRemedy = { at: string; line: string };

/** What was done, in one sentence for Compute and the waiting start. */
export function remedyLine(done: { closed: number; restarted: string[]; refused: string[] }) {
  const parts = [
    done.closed > 0
      ? `closed ${done.closed} container${done.closed === 1 ? "" : "s"} no session used`
      : "",
    done.restarted.length > 0 ? `started ${done.restarted.join(" and ")} again` : "",
    done.refused.length > 0
      ? `could not start ${done.refused.join(" and ")} again (no permission on this machine)`
      : "",
  ].filter(Boolean);
  return parts.length > 0
    ? `To free memory Loki ${parts.join(", and ")}.`
    : "Loki found nothing of its own to close.";
}

export function sanitizeRemedy(raw: unknown): MemoryRemedy | null {
  const r = (raw ?? {}) as { at?: unknown; line?: unknown };
  return typeof r.at === "string" &&
    Number.isFinite(Date.parse(r.at)) &&
    typeof r.line === "string" &&
    r.line.length <= 300
    ? { at: r.at, line: r.line }
    : null;
}
