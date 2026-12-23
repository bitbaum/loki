"use client";

import { useSyncExternalStore } from "react";
import { getJson } from "@/lib/api/fetch";

/**
 * How many decisions wait in the Inbox: one number, read once for every
 * place that shows it (the sidebar, the phone's bar), so they cannot
 * disagree (redesign PRD 6.2: "one count everywhere"). It is the Inbox
 * list's own total (GET /api/v1/inbox?count=1), asked every few seconds while the
 * page is visible, and at once after a decision. Null until it is known, and after a failed read: a count
 * that could not be read is not shown as zero.
 */
const POLL_MS = 15_000;
let count: number | null = null;
let timer: number | null = null;
let started = false;
const listeners = new Set<() => void>();

async function ask() {
  try {
    const body = await getJson<{ total?: number }>("/api/v1/inbox?count=1");
    count = typeof body.total === "number" ? body.total : null;
  } catch {
    count = null;
  }
  for (const listener of listeners) listener();
  schedule();
}

function schedule() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  if (listeners.size === 0 || document.visibilityState !== "visible") return;
  timer = window.setTimeout(() => void ask(), POLL_MS);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void ask();
      else schedule();
    });
  }
  if (listeners.size === 1) void ask();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) schedule();
  };
}

/** Ask again now: a decision was just made (R45). */
export function refreshInboxCount(): void {
  if (listeners.size > 0) void ask();
}

export function useInboxCount(): number | null {
  return useSyncExternalStore(
    subscribe,
    () => count,
    () => null,
  );
}
