/**
 * The Loki composer draft, kept where a killed tab cannot take it.
 *
 * On a phone the browser is not the only process competing for memory. Tap
 * the paperclip, and Android opens a file picker; come back and the tab has
 * been discarded ("Zu wenig Speicher für vorherige Operation", 2026-10-03).
 * The thread survived that — it is in the URL as ?c= — but every word typed
 * into the composer was React state and went with the tab. Dictating a
 * paragraph and losing it to a file picker is the kind of thing that sends an
 * operator back to another app.
 *
 * So the draft is mirrored to localStorage on every keystroke, keyed by the
 * thread it was written in, and read back once when the composer mounts. Only
 * the text: a staged image is base64 in memory and would blow the storage
 * quota, and the picker reopens it in one tap. Reads and writes swallow every
 * error — a private window, a full quota, a browser that lies about storage —
 * because losing persistence is nothing and losing the draft is the bug.
 */

const PREFIX = "loki:draft:";

/** One draft per thread. `null` is the draft on the start page: the message
 *  that will CREATE a thread when sent. */
export function lokiDraftKey(conversationId: string | null): string {
  return `${PREFIX}${conversationId ?? "new"}`;
}

/** An agent brief left in the composer is not a person's draft (R134 item 9). */
export function isLeftoverAgentBrief(text: string): boolean {
  const t = text.trim();
  if (t.length < 280) return false;
  return (
    /^(You are |Read \/home\/|PRIORITY:|EVERY_TURN:)/.test(t) ||
    /LOKI-REDESIGN-PRD|box-runner|pending_commands/.test(t)
  );
}

export function readLokiDraft(key: string): string {
  try {
    const saved = window.localStorage.getItem(key) ?? "";
    if (isLeftoverAgentBrief(saved)) {
      window.localStorage.removeItem(key);
      return "";
    }
    return saved;
  } catch {
    return "";
  }
}

/** Empty (or whitespace) text removes the key rather than storing it: a
 *  cleared composer must not come back as a one-space draft. */
export function writeLokiDraft(key: string, text: string): void {
  try {
    if (text.trim()) {
      window.localStorage.setItem(key, text);
      window.localStorage.setItem(writtenKey(key), String(Date.now()));
    } else {
      window.localStorage.removeItem(key);
      window.localStorage.removeItem(writtenKey(key));
    }
  } catch {
    /* storage unavailable — the in-memory draft still works */
  }
}

/** A draft older than this is not sent on the first press (R37). */
export const OLD_DRAFT_MS = 12 * 60 * 60_000;

const writtenKey = (key: string) => `${key}:at`;

/** When the draft was last written; null when that was never recorded. */
export function lokiDraftWrittenAt(key: string): number | null {
  try {
    const at = Number(window.localStorage.getItem(writtenKey(key)));
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

/** A draft with no recorded time was kept before times were: it is old. */
export function isOldDraft(writtenAt: number | null, now: number): boolean {
  return writtenAt === null || now - writtenAt > OLD_DRAFT_MS;
}

export function clearLokiDraft(key: string): void {
  writeLokiDraft(key, "");
}
