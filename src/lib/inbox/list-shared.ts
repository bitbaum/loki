/**
 * The Inbox's list for the routes that show it: read once for everyone who
 * asks within a few seconds (lib/shared-read).
 *
 * What may be said depends on the PIN, so an unlocked answer is never given to
 * a locked page: the two are kept apart.
 */
import { isPrivateZoneLocked } from "@/lib/private-zone";
import { sharedRead } from "@/lib/shared-read";
import { loadInbox, type LoadedInbox } from "./list-load";

/** Sent by the page right after a decision, so the answer is not the kept one. */
export const INBOX_FRESH_HEADER = "x-loki-fresh";

const read = sharedRead<LoadedInbox>({
  ttlMs: 15_000,
  maxKeys: 200,
  keep: (inbox) => inbox.unread.length === 0,
});

export async function readInbox(
  userId: string,
  opts: { fresh?: boolean } = {},
): Promise<LoadedInbox> {
  const locked = await isPrivateZoneLocked(userId).catch(() => true);
  return read(`${userId}:${locked ? "locked" : "open"}`, () => loadInbox(userId), opts.fresh);
}
