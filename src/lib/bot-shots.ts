/**
 * Pictures a bot's browser took, kept for a week and served by a name nobody
 * can guess.
 *
 * A chat thread shows a picture only from a web address (chatkit's Markdown
 * refuses data: URLs), so the picture has to live somewhere a thread can
 * point at. The name is 32 random hex characters: knowing it is the right to
 * see it, the same rule as a preview link. A picture can show a signed-in
 * page, so they are not listed anywhere, not kept past seven days, and the
 * folder is this server's alone. With a bucket (lib/media/r2.ts) they are
 * kept in its private part instead of the folder, under the same name, and
 * the same week is enforced there (sweepCached).
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { readdir, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readCached, sweepCached, writeCached, type CachedName } from "@/lib/media/private-cache";

export const SHOT_TTL_MS = 7 * 24 * 60 * 60_000;
/** A JPEG of one viewport is well under this; anything larger is not one of ours. */
export const SHOT_MAX_BYTES = 1_500_000;
const SHOT_MAX_FILES = 2_000;
const TOKEN = /^[0-9a-f]{32}$/;

function shotDir(): string {
  const base =
    process.env.LOKI_BOT_BROWSER_DIR?.trim() || path.join(os.tmpdir(), "loki-bot-browser");
  const dir = path.join(base, "shots");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function isShotToken(v: string): boolean {
  return TOKEN.test(v);
}

/** Which files are over: older than a week, or beyond the newest SHOT_MAX_FILES. Pure. */
export function shotsToDrop(
  files: readonly { name: string; mtimeMs: number }[],
  now: number,
  max = SHOT_MAX_FILES,
): string[] {
  const fresh = files.filter((f) => now - f.mtimeMs < SHOT_TTL_MS);
  const old = files.filter((f) => now - f.mtimeMs >= SHOT_TTL_MS).map((f) => f.name);
  const extra = [...fresh]
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(max)
    .map((f) => f.name);
  return [...old, ...extra];
}

let lastSweep = 0;
async function sweep(dir: string, now: number): Promise<void> {
  if (now - lastSweep < 10 * 60_000) return;
  lastSweep = now;
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(".jpg"));
  const files: { name: string; mtimeMs: number }[] = [];
  for (const name of names) {
    const st = await stat(path.join(dir, name)).catch(() => null);
    if (st) files.push({ name, mtimeMs: st.mtimeMs });
  }
  for (const name of shotsToDrop(files, now))
    await unlink(path.join(dir, name)).catch(() => undefined);
}

const SHOTS_PREFIX = "cache/bot-shots/";
const shotName = (token: string): CachedName => ({
  key: `${SHOTS_PREFIX}${token}.jpg`,
  file: path.join(shotDir(), `${token}.jpg`),
});

/** Keep a JPEG (base64) and return its name, or null when it cannot be kept. */
export async function saveShot(base64: string): Promise<string | null> {
  try {
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length === 0 || bytes.length > SHOT_MAX_BYTES) return null;
    const token = randomBytes(16).toString("hex");
    const kept = await writeCached(shotName(token), bytes, "image/jpeg");
    if (kept === "disk") void sweep(shotDir(), Date.now());
    else void sweepCached(SHOTS_PREFIX, SHOT_TTL_MS);
    return token;
  } catch {
    return null;
  }
}

export async function readShot(token: string): Promise<Buffer | null> {
  if (!isShotToken(token)) return null;
  return readCached(shotName(token), SHOT_TTL_MS);
}

/** The address a thread shows the picture from. */
export function shotUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/api/orangecat/shot/${token}`;
}
