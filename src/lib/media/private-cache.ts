/**
 * Pictures Loki takes and keeps for a while (a bot's browser shot, a private
 * site's tile, a preview's before/after): in the private bucket when this
 * deployment has one, in a folder on this server otherwise, exactly as before.
 *
 * A picture is named twice: its key in the bucket and its file on disk. A read
 * tries the bucket, then the file (a picture taken before the bucket, or while
 * it could not be reached, is still found); a write goes to the bucket, and to
 * the file only when there is no bucket or it would not take it.
 */
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { mediaBucket, plainError, type MediaBucket } from "./r2";

export interface CachedName {
  /** The key in the bucket (relative: lib/media/r2.ts adds the private prefix). */
  key: string;
  /** The file on this server's disk. */
  file: string;
}

/** The picture, if it is kept and younger than `ttlMs` (null: no age limit). */
export async function readCached(
  name: CachedName,
  ttlMs: number | null,
  bucket: MediaBucket | null = mediaBucket(),
  now = Date.now(),
): Promise<Buffer | null> {
  if (bucket) {
    try {
      const held = await bucket.get(name.key);
      if (held && (ttlMs === null || held.modifiedMs === null || now - held.modifiedMs < ttlMs))
        return held.bytes;
    } catch (e) {
      console.warn("[media] cache read fell back to disk:", plainError(e));
    }
  }
  const info = await stat(name.file).catch(() => null);
  if (!info?.isFile() || (ttlMs !== null && now - info.mtimeMs >= ttlMs)) return null;
  return readFile(name.file).catch(() => null);
}

/** Keep the picture: the bucket, or the file when there is no bucket or it would not take it. */
export async function writeCached(
  name: CachedName,
  bytes: Buffer,
  contentType: string,
  bucket: MediaBucket | null = mediaBucket(),
): Promise<"bucket" | "disk"> {
  if (bucket) {
    try {
      await bucket.put(name.key, bytes, contentType);
      return "bucket";
    } catch (e) {
      console.warn("[media] cache write fell back to disk:", plainError(e));
    }
  }
  await mkdir(path.dirname(name.file), { recursive: true, mode: 0o700 });
  await writeFile(name.file, bytes, { mode: 0o600 });
  return "disk";
}

const swept = new Map<string, number>();

/**
 * Delete what is older than `ttlMs` under a prefix of the bucket — the
 * bucket's version of a folder sweep, so a picture promised to last a week
 * does not last forever. At most once per `everyMs` per prefix; never throws.
 */
export async function sweepCached(
  prefix: string,
  ttlMs: number,
  bucket: MediaBucket | null = mediaBucket(),
  now = Date.now(),
  everyMs = 10 * 60_000,
): Promise<number> {
  if (!bucket) return 0;
  if (now - (swept.get(prefix) ?? 0) < everyMs) return 0;
  swept.set(prefix, now);
  let dropped = 0;
  try {
    for (const o of await bucket.list(prefix)) {
      if (o.modifiedMs !== null && now - o.modifiedMs >= ttlMs) {
        await bucket.delete(o.key);
        dropped++;
      }
    }
  } catch (e) {
    console.warn("[media] sweep of", prefix, "stopped:", plainError(e));
  }
  return dropped;
}
