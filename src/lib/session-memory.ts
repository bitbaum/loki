/**
 * A session's memory gauge (R39): what its container holds now against what
 * one session may hold. The line at which it warns is the runner's own
 * (lib/agent-execution/box-watch). Client-safe.
 */
import { BOX_MEMORY_WARN_SHARE } from "@/lib/agent-execution/box-watch";

export type SessionMemory = { heldBytes: number; capBytes: number };

const GB = 1024 ** 3;

export function sessionMemoryOf(value: unknown): SessionMemory | null {
  const m = value as Partial<SessionMemory> | null | undefined;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  return m && ok(m.heldBytes) && ok(m.capBytes)
    ? { heldBytes: Math.round(m.heldBytes), capBytes: Math.round(m.capBytes) }
    : null;
}

export type MemoryGauge = {
  /** 0 to 1, never more. */
  share: number;
  tone: "ok" | "warn" | "over";
  /** "2.1 of 5.0 GB". */
  words: string;
  /** What it means, once it is worth saying. */
  note: string | null;
};

export function memoryGauge(memory: SessionMemory | null | undefined): MemoryGauge | null {
  if (!memory) return null;
  const share = memory.heldBytes / memory.capBytes;
  const tone = share >= 1 ? "over" : share >= BOX_MEMORY_WARN_SHARE ? "warn" : "ok";
  return {
    share: Math.min(1, share),
    tone,
    words: `${(memory.heldBytes / GB).toFixed(1)} of ${(memory.capBytes / GB).toFixed(1)} GB`,
    note:
      tone === "ok"
        ? null
        : tone === "warn"
          ? "Near its limit. Loki stops a session that goes over when the computer runs short."
          : "Over its limit. Loki stops it if the computer runs short of memory. Its files are kept.",
  };
}
