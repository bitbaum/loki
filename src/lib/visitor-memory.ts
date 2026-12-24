"use client";

import { useSyncExternalStore } from "react";

/**
 * What this browser already did, so a signed-out page does not ask for it
 * again (redesign PRD 6.1.1): it asked for the waitlist, it confirmed, or
 * somebody has an account here. One word, never a name or an address, and it
 * decides only which words are shown.
 */
export type VisitorMemory = "asked" | "listed" | "account";

const KEY = "loki-visitor";
const KNOWN: readonly VisitorMemory[] = ["asked", "listed", "account"];
const CHANGED = "loki-visitor-changed";

export function readVisitor(storage: Pick<Storage, "getItem">): VisitorMemory | null {
  try {
    const raw = storage.getItem(KEY);
    return KNOWN.find((known) => known === raw) ?? null;
  } catch {
    return null;
  }
}

/** What to keep after `next` happened. An account outranks the waitlist, and
 *  asking again does not undo a confirmation. */
export function afterVisit(before: VisitorMemory | null, next: VisitorMemory): VisitorMemory {
  if (before === null) return next;
  return KNOWN.indexOf(next) > KNOWN.indexOf(before) ? next : before;
}

export function rememberVisitor(next: VisitorMemory) {
  try {
    localStorage.setItem(KEY, afterVisit(readVisitor(localStorage), next));
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    /* No storage: the page asks again, as it did before. */
  }
}

export function forgetVisitor() {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    /* Nothing was kept. */
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

/** Null on the server and until the page has loaded. */
export function useVisitor(): VisitorMemory | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return readVisitor(localStorage);
      } catch {
        return null;
      }
    },
    () => null,
  );
}
