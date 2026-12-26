import { sideOf, type TabPosition } from "./placement";

/**
 * What one person chose about the feedback tab on one site, in localStorage:
 * whether it is hidden, and where they moved it.
 *
 * Scoped by token so a choice made on one customer's site does not follow the
 * person to another. Every access is wrapped: Safari in private mode throws on
 * localStorage, and a widget that cannot render because storage is unavailable
 * would be a worse bug than one that forgets a preference.
 */
const VISITOR_KEY = (token: string) => `fc-widget-pos:${token.slice(0, 24)}`;
const DRAG_KEY = (token: string) => `fc-widget-drag:${token.slice(0, 24)}`;

function readJson(key: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: object | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the choice just does not persist */
  }
}

export const readHidden = (token: string): boolean => readJson(VISITOR_KEY(token))?.hidden === true;

export const writeHidden = (token: string, hidden: boolean): void =>
  writeJson(VISITOR_KEY(token), hidden ? { hidden: true } : null);

/** Where this person moved the tab, or null for its own home. A height saved
 *  while the button could still go lower is read as is and clamped where it is
 *  used. A corner chosen in the oldest menu ("Move to other corner") still
 *  says which side they wanted. */
export function readPosition(token: string): TabPosition | null {
  const v = readJson(DRAG_KEY(token));
  if ((v?.side === "left" || v?.side === "right") && typeof v.y === "number" && isFinite(v.y))
    return { side: v.side, y: Math.min(1, Math.max(0, v.y)) };
  const corner = readJson(VISITOR_KEY(token));
  return corner?.corner ? { side: sideOf(corner), y: 0.5 } : null;
}

export function writePosition(token: string, value: TabPosition | null): void {
  writeJson(DRAG_KEY(token), value);
  // Back to its home means the old corner choice goes too.
  if (value === null && !readHidden(token)) writeJson(VISITOR_KEY(token), null);
}

/**
 * Fired on `window` whenever `Loki.hidden` changes (detail: `{ hidden }`), so
 * a host's own on/off switch stays in step with the menu inside the widget.
 * Loki's account menu listens for it (src/lib/open-feedback.ts).
 */
export const VISIBILITY_EVENT = "loki:visibility";

/**
 * Fired on `window` whenever `Loki.status` changes (detail: the new status), so
 * a host that draws its own launcher (`data-fc-place="host"`) can show the
 * same state the tab would: whether Loki is watching, and how
 * many things it said while the panel was closed.
 */
export const STATUS_EVENT = "loki:status";

/** What a host-drawn launcher shows. `owner` is false for an ordinary visitor,
 *  who gets the plain tab: no watching state, no count. */
export type LauncherStatus = { owner: boolean; watching: boolean; unread: number };

/** The fragment that brings a hidden launcher back: `https://site/page#loki`. */
export const RESTORE_HASH = "loki";

/**
 * Did this visit ask for the launcher back? Reads `#loki` (alone or among other
 * `&`-joined fragment parts), then removes it from the address bar so a copied
 * link does not carry it. A fragment never reaches any server, so this works on
 * every host without a deploy.
 */
export function restoreRequested(): boolean {
  const parts = location.hash.replace(/^#/, "").split("&");
  if (!parts.includes(RESTORE_HASH)) return false;
  const kept = parts.filter((p) => p && p !== RESTORE_HASH);
  try {
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search + (kept.length ? `#${kept.join("&")}` : ""),
    );
  } catch {
    /* sandboxed frame — the fragment just stays */
  }
  return true;
}
