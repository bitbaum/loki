"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { CloudBuilderScope } from "@/lib/cloud-builder-scope";
import {
  PRESENCE_RETRY_MS,
  isTransientPresenceFailure,
  keepLastPresence,
} from "@/lib/builder-presence-poll";

export type BuilderPresenceSnapshot = {
  runnerConnected: boolean | null;
  runtimeAvailable: boolean;
  builderPresence: { cloud: boolean; local: boolean; any: boolean } | null;
  /**
   * May this account use the shared cloud builder? null until the first poll
   * lands. The fact every "connect Loki Desktop" offer has to check first: for
   * an account that has the cloud, a download is never the way forward.
   */
  cloudBuilderAllowed: boolean | null;
  /** Whose cloud builder this account's "cloud" is (lib/cloud-builder-scope). */
  cloudScope: CloudBuilderScope | null;
};

const EMPTY: BuilderPresenceSnapshot = {
  runnerConnected: null,
  runtimeAvailable: false,
  builderPresence: null,
  cloudBuilderAllowed: null,
  cloudScope: null,
};

const POLL_MS = 15_000;
const STALE_MS = 5_000;

/**
 * One poller, however many readers.
 *
 * This used to be a per-component interval. Each caller fetched
 * /api/builder/presence on its own timer, so /terminal hit it twice per tick
 * for one page, and a surface that wanted presence inside a list — the card
 * under every dispatch in a Loki thread — could not have it without mounting
 * a poller per message. Module state, refcounted: the first subscriber starts
 * the interval, the last one stops it, and every reader sees the same object.
 */
let snapshot: BuilderPresenceSnapshot = EMPTY;
let loadedAt = 0;
/** When a poll last succeeded: how old the snapshot a failure may keep is. */
let lastGoodAt = 0;
let subscribers = 0;
let timer: number | null = null;
let retryTimer: number | null = null;
const listeners = new Set<() => void>();

type PresenceResponse = {
  runnerConnected?: boolean | null;
  runtimeAvailable?: boolean;
  builderPresence?: { cloud: boolean; local: boolean; any: boolean } | null;
  cloudBuilderAllowed?: boolean | null;
  cloudScope?: CloudBuilderScope | null;
};

class PresenceHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function load(isRetry = false): Promise<void> {
  try {
    const res = await fetch("/api/builder/presence");
    if (!res.ok) throw new PresenceHttpError(res.status);
    const data = (await res.json()) as PresenceResponse;
    snapshot = {
      runnerConnected: data.runnerConnected ?? data.builderPresence?.any ?? null,
      runtimeAvailable: data.runtimeAvailable === true,
      builderPresence: data.builderPresence ?? null,
      cloudBuilderAllowed:
        typeof data.cloudBuilderAllowed === "boolean" ? data.cloudBuilderAllowed : null,
      cloudScope:
        data.cloudScope === "fleet" || data.cloudScope === "private" || data.cloudScope === "none"
          ? data.cloudScope
          : null,
    };
    lastGoodAt = Date.now();
  } catch (err) {
    // A 502/503/504 or a dropped connection is the app being briefly away
    // (deploy, watchdog restart), not news about the builders: keep the last
    // answer while it is young and ask again soon (lib/builder-presence-poll).
    const status = err instanceof PresenceHttpError ? err.status : null;
    if (!keepLastPresence(status, lastGoodAt, Date.now())) snapshot = EMPTY;
    if (isTransientPresenceFailure(status) && !isRetry) scheduleRetry();
  }
  loadedAt = Date.now();
  for (const notify of listeners) notify();
}

/**
 * One quick second try after a transient failure. A retry that fails again
 * does not schedule another: the 15s tick takes over, so an app that is down
 * for a minute is not asked every three seconds by every open tab.
 */
function scheduleRetry(): void {
  if (retryTimer !== null || subscribers === 0) return;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    if (subscribers > 0) void load(true);
  }, PRESENCE_RETRY_MS);
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  if (subscribers++ === 0) {
    void load();
    timer = window.setInterval(() => void load(), POLL_MS);
  }
  return () => {
    listeners.delete(notify);
    if (--subscribers === 0) {
      if (timer !== null) window.clearInterval(timer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      timer = null;
      retryTimer = null;
    }
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => EMPTY;

/** Lightweight shared poll for executor honesty chips (Control, Loki, Terminal). */
export function useBuilderPresence(): BuilderPresenceSnapshot {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // A reader mounting onto an already-running poller gets the cached
  // snapshot first and a fresh one right behind it — unless the cache is
  // seconds old, so a thread of twenty dispatch cards mounting at once does
  // not fire twenty fetches.
  useEffect(() => {
    if (subscribers > 1 && Date.now() - loadedAt > STALE_MS) void load();
  }, []);
  return current;
}
