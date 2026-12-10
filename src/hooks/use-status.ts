"use client";

import { usePoll } from "@/hooks/use-poll";
import type { Status } from "@/lib/status/model";

/** How often a screen asks again. The heartbeat itself is slower than this. */
const STATUS_POLL_MS = 15_000;

/**
 * The one status hook (redesign PRD R1): machines, AI tools and sessions,
 * the same answer on every screen that shows them.
 */
export function useStatus(): { status: Status | null; loading: boolean; error: string | null } {
  const { data, loading, error } = usePoll<{ status: Status }>("/api/v1/status", STATUS_POLL_MS);
  return { status: data?.status ?? null, loading, error };
}
