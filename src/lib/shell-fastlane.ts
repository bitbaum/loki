/**
 * The plain shell's key lane, sealed.
 *
 * Keys typed into a plain shell travel web app → shared event bus → the
 * builder's runner. On that bus they are sealed with a key that only the web
 * app and that one runner hold, so what travels can be neither read nor made
 * up by anything else on the bus:
 *
 *   key     HMAC-SHA256(AUTH_SECRET, "shell-fast-v1:<userId>:<tab>"), one per
 *           shell tab. Never stored by the web app (it recomputes it); handed
 *           to the runner once, in the `open_shell` command.
 *   seal    AES-256-GCM, a random 12-byte IV, and the account, tab, builder
 *           channel and timestamp bound in as additional data.
 *   open    refuses a bad tag, any mismatch in that bound data, a timestamp
 *           more than a minute from now, and an IV already seen.
 *
 * Plain shells only (`isShellTab`). node:crypto only, and request-free: the
 * web app and the runner (desktop/src/main) both import this file.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/** How far a sealed payload's timestamp may be from now, either way. */
export const SHELL_FAST_WINDOW_MS = 60 * 1000;

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export type ShellFastChannel = "cloud" | "local";

/**
 * The key for one account's one shell tab. Throws without AUTH_SECRET: there
 * is no fallback value.
 */
export function deriveShellFastKey(
  userId: string,
  tab: string,
  secret: string | undefined = process.env.AUTH_SECRET,
): Buffer {
  const material = secret?.trim();
  if (!material) throw new Error("AUTH_SECRET is required for the shell key lane");
  return createHmac("sha256", material).update(`shell-fast-v1:${userId}:${tab}`).digest();
}

/** The key as it travels in the `open_shell` command. */
export function encodeShellFastKey(key: Buffer): string {
  return key.toString("base64url");
}

/** The key from an `open_shell` command; null unless it is exactly a key. */
export function decodeShellFastKey(value: unknown): Buffer | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  const key = Buffer.from(value, "base64url");
  return key.length === KEY_BYTES ? key : null;
}

function boundData(userId: string, tab: string, ch: ShellFastChannel, ts: number): Buffer {
  return Buffer.from(`${userId}|${tab}|${ch}|${ts}`, "utf8");
}

/** Seal keystroke bytes for one shell tab on one builder. */
export function sealShellKeys(args: {
  key: Buffer;
  userId: string;
  tab: string;
  ch: ShellFastChannel;
  bytes: string;
  now?: number;
}): { s: string; ts: number } {
  const ts = args.now ?? Date.now();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", args.key, iv);
  cipher.setAAD(boundData(args.userId, args.tab, args.ch, ts));
  const sealed = Buffer.concat([cipher.update(args.bytes, "utf8"), cipher.final()]);
  return { s: Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString("base64url"), ts };
}

/**
 * Open a sealed payload: the bytes, or null. `seen` is the opener's own record
 * of IVs inside the window (the runner keeps one per tab); a payload that
 * opens is written into it, and entries past the window are dropped.
 */
export function openShellKeys(args: {
  key: Buffer;
  userId: string;
  tab: string;
  ch: ShellFastChannel;
  s: unknown;
  ts: unknown;
  now?: number;
  seen: Map<string, number>;
}): string | null {
  const now = args.now ?? Date.now();
  const { s, ts, seen } = args;
  if (typeof s !== "string" || typeof ts !== "number" || !Number.isFinite(ts)) return null;
  if (Math.abs(now - ts) > SHELL_FAST_WINDOW_MS) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  const raw = Buffer.from(s, "base64url");
  if (raw.length < IV_BYTES + TAG_BYTES) return null;
  const iv = raw.subarray(0, IV_BYTES);
  const tag = raw.subarray(raw.length - TAG_BYTES);
  const sealed = raw.subarray(IV_BYTES, raw.length - TAG_BYTES);
  let bytes: string;
  try {
    const decipher = createDecipheriv("aes-256-gcm", args.key, iv);
    decipher.setAAD(boundData(args.userId, args.tab, args.ch, ts));
    decipher.setAuthTag(tag);
    bytes = Buffer.concat([decipher.update(sealed), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
  for (const [id, at] of seen) {
    if (now - at > SHELL_FAST_WINDOW_MS) seen.delete(id);
  }
  const id = iv.toString("base64url");
  if (seen.has(id)) return null;
  seen.set(id, ts);
  return bytes;
}
