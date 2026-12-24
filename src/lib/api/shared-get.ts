import { getJson } from "./fetch";

/** Parts of one page that mount together ask within this time of each other. */
const TOGETHER_MS = 250;

interface Asked {
  at: number;
  waiting: number;
  stop: AbortController;
  answer: Promise<unknown>;
}
const asked = new Map<string, Asked>();

export interface SharedGet<T> {
  answer: Promise<T>;
  /** Call once, when the answer is no longer wanted. The last to leave stops the request. */
  leave: () => void;
}

/**
 * GET as JSON, one request for everyone who asks for the same address at the
 * same moment. A project page with 50 stopped reports asked for the AI tools
 * 50 times, one after another (24 Dec 2026).
 *
 * `alone` starts a new request: a refresh after a write must not be answered
 * by a request that left before it.
 */
export function sharedGet<T>(url: string, { alone = false } = {}): SharedGet<T> {
  const now = Date.now();
  let entry = alone ? undefined : asked.get(url);
  if (!entry || now - entry.at > TOGETHER_MS) {
    const stop = new AbortController();
    entry = { at: now, waiting: 0, stop, answer: getJson<unknown>(url, { signal: stop.signal }) };
    const mine = entry;
    asked.set(url, mine);
    const forget = () => {
      if (asked.get(url) === mine) asked.delete(url);
    };
    mine.answer.then(forget, forget);
  }
  const joined = entry;
  joined.waiting += 1;
  let here = true;
  return {
    answer: joined.answer as Promise<T>,
    leave: () => {
      if (!here) return;
      here = false;
      joined.waiting -= 1;
      if (joined.waiting > 0) return;
      if (asked.get(url) === joined) asked.delete(url);
      joined.stop.abort();
    },
  };
}
