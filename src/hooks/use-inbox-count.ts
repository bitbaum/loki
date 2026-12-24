"use client";

import { useSyncExternalStore } from "react";
import { getJson } from "@/lib/api/fetch";
import { LOKI_REFRESH_EVENT } from "@/lib/client-events";
import type { LoadedInbox } from "@/lib/inbox/list-load";

/**
 * The Inbox, read once for every place that shows it: the list, the bell, the
 * sidebar, search and Talk. Each used to ask on its own clock, so the bell could
 * say 5 beside a list of 4 (R45). One request, one answer, one number.
 *
 * While only the number is shown it asks for the number (`?count=1`); while a
 * list is open it asks for the list, whose total IS the number. It asks again
 * every few seconds while the page is visible, when the page comes back, on
 * pull-to-refresh, and at once after a decision (`refreshInbox`).
 *
 * The number is null until it is known and after a failed read: a count that
 * could not be read is not shown as zero, nor as the old one.
 */
const POLL_MS = 20_000;
/** Told to the server right after a decision (lib/inbox/list-shared). */
const FRESH = { headers: { "x-loki-fresh": "1" } };

export type InboxState = {
  inbox: LoadedInbox | null;
  count: number | null;
  /** True only until the first answer for the list lands. */
  loading: boolean;
  /** The last read failed. What is shown, if anything, is from before. */
  failed: boolean;
  /** When the list now shown was read. */
  readAt: string | null;
};

const EMPTY: InboxState = { inbox: null, count: null, loading: true, failed: false, readAt: null };
let state: InboxState = EMPTY;
const listReaders = new Set<() => void>();
const countReaders = new Set<() => void>();
let timer: number | null = null;
let started = false;
/** The newest question asked. An answer to an older one is thrown away. */
let asked = 0;

const watched = () => listReaders.size + countReaders.size > 0;

function set(next: Partial<InboxState>) {
  state = { ...state, ...next };
  for (const tell of [...listReaders, ...countReaders]) tell();
}

async function ask(fresh = false) {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const mine = ++asked;
  const whole = listReaders.size > 0;
  const options = fresh ? FRESH : undefined;
  try {
    if (whole) {
      const { inbox } = await getJson<{ inbox: LoadedInbox }>("/api/v1/inbox", options);
      if (mine !== asked) return;
      set({
        inbox,
        count: inbox.total,
        loading: false,
        failed: false,
        readAt: new Date().toISOString(),
      });
    } else {
      const body = await getJson<{ total?: number }>("/api/v1/inbox?count=1", options);
      if (mine !== asked) return;
      const count = typeof body.total === "number" ? body.total : null;
      // A list kept from before that says another number is out of date.
      const kept = state.inbox && state.inbox.total === count ? state.inbox : null;
      set({ count, failed: false, inbox: kept, loading: kept === null });
    }
  } catch {
    if (mine !== asked) return;
    set({ count: null, failed: true, ...(whole ? { loading: false } : {}) });
  }
  schedule();
}

function schedule() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  if (!watched() || document.visibilityState !== "visible") return;
  timer = window.setTimeout(() => void ask(), POLL_MS);
}

function start() {
  if (started) return;
  started = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && watched()) void ask();
    else schedule();
  });
  window.addEventListener(LOKI_REFRESH_EVENT, () => refreshInbox());
}

function join(readers: Set<() => void>, tell: () => void) {
  start();
  const first = readers === listReaders ? readers.size === 0 : !watched();
  readers.add(tell);
  if (first) void ask();
  return () => {
    readers.delete(tell);
    if (!watched()) schedule();
  };
}
const joinList = (tell: () => void) => join(listReaders, tell);
const joinCount = (tell: () => void) => join(countReaders, tell);
const idle = () => () => {};

/** Ask again now: a decision was just made, here or on another part of the page.
 *  Told twice about one decision (the button and its panel), it asks once. */
let soon: number | null = null;
export function refreshInbox(): void {
  if (soon !== null) return;
  soon = window.setTimeout(() => {
    soon = null;
    if (watched()) void ask(true);
  }, 50);
}

/** The whole list. `on: false` reads nothing (a box that is closed). */
export function useInbox(on = true): InboxState & { refetch: () => void } {
  const now = useSyncExternalStore(
    on ? joinList : idle,
    () => state,
    () => EMPTY,
  );
  return { ...now, refetch: refreshInbox };
}

export function useInboxCount(): number | null {
  return useSyncExternalStore(
    joinCount,
    () => state.count,
    () => null,
  );
}
