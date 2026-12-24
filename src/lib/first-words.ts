import { PROJECT_BRIEF_MAX } from "@/config/project-brief";

/**
 * What a visitor said on the homepage before they had an account.
 *
 * The homepage's headline is "Say what you want", and its one action is a box
 * to say it in. A signed-out visitor still has to create an account, so the
 * sentence is kept in this tab (sessionStorage) across sign-up and onboarding
 * and handed to the new-project form at the end. Fleet "No dead ends": context
 * that arrives survives the detours.
 *
 * Kept in the browser only: nothing is sent or stored on the server until the
 * person presses the form's own button. A different tab (an emailed link) does
 * not have it; they land where they always did, with nothing lost but typing.
 */
const KEY = "loki:first-words";

/** As long as the new-project form and its route take (one number for all
 *  three: config/project-brief). */
const MAX = PROJECT_BRIEF_MAX;

/** A sentence older than this was for another visit: it is dropped unread. */
const MAX_AGE_MS = 60 * 60 * 1000;

export function saveFirstWords(text: string): void {
  const words = text.trim().slice(0, MAX);
  if (!words) return;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), words }));
  } catch {
    // Storage is off (private mode): the visitor simply types it again later.
  }
}

export function readFirstWords(): string | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return null;
    const { at, words } = saved as { at?: unknown; words?: unknown };
    if (typeof at !== "number" || typeof words !== "string") return null;
    if (Date.now() - at > MAX_AGE_MS) return null;
    return words.trim().slice(0, MAX) || null;
  } catch {
    return null;
  }
}

export function clearFirstWords(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Where a website somebody described gets written: Loki does it on its own
 *  server, so it needs no repository and no computer. It only prefills. */
export function firstSiteHref(text: string): string {
  return `/sites/new?words=${encodeURIComponent(text.trim().slice(0, MAX))}`;
}

/** A website, in the words people use for one (English, German, French, Italian). */
const SITE_WORDS =
  /\b(web ?sites?|web ?pages?|home ?pages?|landing ?pages?|sites?|web ?seiten?|site (?:web|internet)|sito(?: web)?)\b/i;
/** Something Loki's own site writer does not make: software, or work on what exists. */
const MORE_THAN_A_SITE =
  /\b(apps?|applications?|software|saas|api|bots?|games?|dashboards?|plugins?|extensions?|log ?ins?|accounts?|database|repo(?:sitory)?|existing|redesign|my (?:current|old|own) (?:web ?)?site)\b|github\.com/i;

/** They asked for a website and nothing more: Loki can write it on its own. */
export function asksForWebsite(text: string): boolean {
  return SITE_WORDS.test(text) && !MORE_THAN_A_SITE.test(text);
}

/** Where a sentence said before signing in lands: the page that writes a
 *  website when it asks for one, else the new-project form. */
export function firstWordsHref(text: string): string {
  return asksForWebsite(text) ? firstSiteHref(text) : newProjectHref(text);
}

/** The new-project form, with the brief filled in. It only prefills; nothing
 *  is created until its button. */
export function newProjectHref(text: string): string {
  return `/control/new-from-scratch?brief=${encodeURIComponent(text.trim().slice(0, MAX))}`;
}
