/**
 * "Send this page to Loki" from the person's OWN browser (the Loki extension,
 * extension/src/background.ts): the page they are looking at — address,
 * title, a picture of what they see — kept for them alone, so the Terminal's
 * browser panel can show it and "Fix this" can send it to a session.
 *
 * Why their own browser: it is signed in as them, so Google and everything
 * else just works, where an automated browser is refused (G, 8 Dec 2026).
 * Nothing is read without their click: the extension sends one page per press.
 *
 * Kept in this process's memory for two hours, newest only, per account —
 * never written to disk. Loki runs as one process on its server; a restart
 * forgets it, which is the right failure for a picture of someone's screen.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const OWN_PAGE_TTL_MS = 2 * 60 * 60_000;
/** A JPEG of one screen, as the extension takes it, with room to spare. */
export const OWN_PAGE_IMAGE_MAX = 3_000_000;

export const OwnPageBody = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    .refine((u) => /^https?:\/\//.test(u), "an http(s) page"),
  title: z.string().trim().max(300).default(""),
  image: z.string().startsWith("data:image/jpeg;base64,").max(OWN_PAGE_IMAGE_MAX),
});

export type OwnPage = z.infer<typeof OwnPageBody> & { at: string };

const pages = new Map<string, OwnPage>();

export function keepOwnPage(userId: string, page: z.infer<typeof OwnPageBody>, now = Date.now()) {
  pages.set(userId, { ...page, at: new Date(now).toISOString() });
}

/** This account's last page, while it is fresh; nobody else's, ever. */
export function ownPageFor(userId: string, now = Date.now()): OwnPage | null {
  const p = pages.get(userId);
  if (!p) return null;
  if (now - Date.parse(p.at) > OWN_PAGE_TTL_MS) {
    pages.delete(userId);
    return null;
  }
  return p;
}

export function forgetOwnPage(userId: string) {
  pages.delete(userId);
}

/**
 * The key the extension sends instead of a cookie. A browser does not send
 * Loki's session cookie (SameSite=Lax) with an extension's request — measured
 * 8 Dec 2026 — so the extension's script on Loki's own pages, where the
 * session IS sent, fetches this key once and keeps it. It can do one thing:
 * post a page to that account's panel. HMAC under AUTH_SECRET with its own
 * label, so it never passes for another of Loki's signed values.
 */
export const OWN_PAGE_KEY_TTL_MS = 30 * 24 * 60 * 60_000;
const KEY_LABEL = "loki:own-page-key:v1";

function sign(payload: string): string | null {
  const secret = process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (!secret) return null;
  return createHmac("sha256", secret).update(`${KEY_LABEL}:${payload}`).digest("base64url");
}

export function ownPageKey(
  userId: string,
  now = Date.now(),
): { key: string; expiresAt: number } | null {
  const expiresAt = now + OWN_PAGE_KEY_TTL_MS;
  const sig = sign(`${userId}.${expiresAt}`);
  return sig ? { key: `opk1.${userId}.${expiresAt}.${sig}`, expiresAt } : null;
}

/** Whose key this is, or null when it is not ours, altered or expired. */
export function ownPageKeyUser(key: string | null | undefined, now = Date.now()): string | null {
  const parts = (key ?? "").split(".");
  if (parts.length !== 4 || parts[0] !== "opk1") return null;
  const [, userId, expRaw, sig] = parts;
  const expiresAt = Number(expRaw);
  if (!userId || !Number.isFinite(expiresAt) || now > expiresAt) return null;
  const expected = sign(`${userId}.${expiresAt}`);
  if (!expected) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? userId : null;
}
