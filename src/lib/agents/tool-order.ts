/**
 * Which AI tool first when nobody said: the one with the most of its limit
 * left. One rule for New session, a handoff, a switch and a retry, so they
 * cannot recommend different tools for the same moment. A person's own order
 * always comes before it. Pure.
 */
import { AUTO_MODE } from "@/lib/auto-mode/router";

export type ToolRoom = {
  /** Share of its tightest limit still left, 0 to 1; null when not read. */
  left?: number | null;
  /** Its maker charges for each use on this machine (billsByUse). */
  billed?: boolean;
  /** Never picked by Loki. */
  lastResort?: boolean;
};

/** A sign-in that is a subscription although it arrives as a variable. */
const PLAN_TOKENS = new Set(["CLAUDE_CODE_OAUTH_TOKEN"]);

/**
 * Whether using this tool here costs money by the use: it runs on an API key,
 * not on a plan. Starting work on it by itself would spend what nobody agreed
 * to, so Loki always asks first.
 */
export function billsByUse(entry: {
  auth: string;
  authVia?: string | null;
  authMode?: string | null;
}): boolean {
  if (entry.auth === "key") return !PLAN_TOKENS.has(entry.authVia ?? "");
  return entry.auth === "login" && /api-?key|vertex/i.test(entry.authMode ?? "");
}

export const BILLED_WORDS = "It runs on a key here, so its maker charges for each use.";

/** Tenths: a few percent more is no reason to prefer another tool. */
const worth = (room: ToolRoom | undefined) =>
  Math.round((room?.left ?? AUTO_MODE.unknownRoom) * 10);

/** `ids` with the most room first; equal ones keep their place. */
export function byRoom(
  ids: readonly string[],
  roomOf: (id: string) => ToolRoom | undefined,
): string[] {
  const rank = (id: string) => {
    const room = roomOf(id);
    return room?.lastResort ? 2 : room?.billed ? 1 : 0;
  };
  return [...ids].sort((a, b) => rank(a) - rank(b) || worth(roomOf(b)) - worth(roomOf(a)));
}

/** "62% of its limit left", or null when it was not read. */
export function roomWords(left: number | null | undefined): string | null {
  return typeof left === "number" ? `${Math.round(left * 100)}% of its limit left` : null;
}
