"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { BuilderChannel } from "@/lib/event-stream-types";
import type { TerminalContext } from "@/app/api/terminal/context/route";
import type { SessionIndexRow } from "@/lib/session-index-load";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";
import { tabsWithoutHomeStandIn, useStartedSession } from "./started-session";

export type TerminalStatusAnswer = {
  channel: BuilderChannel;
  machineId?: string;
  tabs: string[];
  unavailable: { code: string; message: string } | null;
  context: TerminalContext;
  other: {
    channel: BuilderChannel;
    tabs: string[];
    unavailable: { code: string; message: string } | null;
    context: TerminalContext | null;
  } | null;
  sessions: SessionIndexRow[];
  devices?: FleetDeviceSummary[];
  presence: BuilderPresenceSnapshot;
};

type Store = {
  key: string;
  data: TerminalStatusAnswer | null;
  loading: boolean;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  inflight: boolean;
};

const stores = new Map<string, Store>();
const POLL_MS = 5_000;

function storeFor(key: string): Store {
  let store = stores.get(key);
  if (!store) {
    store = { key, data: null, loading: true, listeners: new Set(), timer: null, inflight: false };
    stores.set(key, store);
  }
  return store;
}

function emit(store: Store) {
  for (const listener of store.listeners) listener();
}

async function pull(store: Store) {
  if (store.inflight) return;
  store.inflight = true;
  try {
    const res = await fetch(`/api/terminal/status?${store.key}`, { cache: "no-store" });
    if (res.ok) {
      store.data = (await res.json()) as TerminalStatusAnswer;
    }
  } catch {
    // Keep the last answer: a missed poll is not "nothing is open".
  } finally {
    store.loading = false;
    store.inflight = false;
    emit(store);
    // One clock: a refresh between two polls replaces the waiting one.
    if (store.timer) clearTimeout(store.timer);
    store.timer = null;
    if (store.listeners.size > 0) {
      store.timer = setTimeout(() => void pull(store), POLL_MS);
    }
  }
}

function subscribe(key: string, listener: () => void) {
  const store = storeFor(key);
  store.listeners.add(listener);
  if (store.listeners.size === 1) void pull(store);
  return () => {
    store.listeners.delete(listener);
    if (store.listeners.size === 0 && store.timer) {
      clearTimeout(store.timer);
      store.timer = null;
    }
  };
}

/** One poll for the Terminal page: tabs, context, sessions, devices, presence. */
export function useTerminalStatus(
  channel: BuilderChannel,
  other: BuilderChannel | null,
  machineId?: string | null,
) {
  const params = new URLSearchParams({ channel });
  if (other) params.set("other", other);
  if (machineId && channel === "local") params.set("machine", machineId);
  const key = params.toString();
  const subscribeKey = useCallback((listener: () => void) => subscribe(key, listener), [key]);
  const answer = useSyncExternalStore(
    subscribeKey,
    () => storeFor(key).data,
    () => null,
  );
  const started = useStartedSession();
  const data = useMemo(
    () =>
      answer && {
        ...answer,
        tabs: tabsWithoutHomeStandIn(answer.tabs, started),
        other: answer.other && {
          ...answer.other,
          tabs: tabsWithoutHomeStandIn(answer.other.tabs, started),
        },
      },
    [answer, started],
  );
  const loading = useSyncExternalStore(
    subscribeKey,
    () => storeFor(key).loading && !storeFor(key).data,
    () => true,
  );
  const refresh = useCallback(() => {
    void pull(storeFor(key));
  }, [key]);
  useEffect(() => {
    // Keep the store alive for this mount; subscribe already starts the poll.
  }, [key]);
  return { data, loading, refresh };
}
