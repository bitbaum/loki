/**
 * A report's screenshots, wherever they are kept.
 *
 * They arrive as data URLs (lib/feedback/attachment-schema.ts). With a bucket
 * (lib/media/r2.ts) they are written there at ingest and the row keeps their
 * keys (`site_feedback.screenshot_keys`); without one, or when the bucket
 * would not take them, the row keeps the data URLs (`screenshots`) as it
 * always did, and the drain moves them later. Readers ask here and never
 * care which.
 */
import { feedbackShotKey, parseImageDataUrl, placeNew, toDataUrl } from "@/lib/media/objects";
import { forgetMedia, mediaBucket, type MediaBucket } from "@/lib/media/r2";

type Kept = { screenshots?: string[] | null; screenshotKeys?: string[] | null };

/** How many screenshots a row has, in either place. */
export function screenshotCount(row: Kept | null | undefined): number {
  return row?.screenshotKeys?.length || row?.screenshots?.length || 0;
}

/**
 * The values to insert: the screenshots moved into the bucket when there is
 * one and it took every one of them, otherwise exactly what was given.
 * All or nothing per row, so a row's screenshots are never split.
 */
export async function placeScreenshots<
  T extends { userId: string; screenshots?: string[] | null; screenshotKeys?: string[] | null },
>(values: T, bucket: MediaBucket | null = mediaBucket()): Promise<T> {
  const shots = values.screenshots ?? [];
  if (!bucket || shots.length === 0) return values;
  const parsed = shots.map(parseImageDataUrl);
  if (parsed.some((p) => p === null)) return values;
  const keys: (string | null)[] = [];
  for (const p of parsed) {
    const { mimeType, bytes } = p!;
    keys.push(await placeNew(bucket, feedbackShotKey(values.userId, mimeType), bytes, mimeType));
    if (!keys[keys.length - 1]) break;
  }
  if (keys.length !== shots.length || keys.some((k) => !k)) {
    void forgetMedia({ keys }, bucket);
    return values;
  }
  return { ...values, screenshots: null, screenshotKeys: keys as string[] };
}

/**
 * The screenshots as data URLs, in order (the inbox renders them as-is).
 * Throws when they are in the bucket and the bucket cannot be read.
 */
export async function screenshotDataUrls(
  row: Kept,
  bucket: MediaBucket | null = mediaBucket(),
): Promise<string[]> {
  if (row.screenshotKeys?.length) {
    if (!bucket) throw new Error("screenshots are in the bucket, and this server has no bucket");
    const out: string[] = [];
    for (const key of row.screenshotKeys) {
      const held = await bucket.get(key);
      if (held) out.push(toDataUrl(held.bytes, held.contentType.split(";")[0].trim()));
    }
    return out;
  }
  return row.screenshots ?? [];
}

/** One screenshot as bytes, or null when the row has no such one. Throws when the bucket cannot be read. */
export async function screenshotAt(
  row: Kept,
  n: number,
  bucket: MediaBucket | null = mediaBucket(),
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  const key = row.screenshotKeys?.[n];
  if (key) {
    if (!bucket) throw new Error("screenshots are in the bucket, and this server has no bucket");
    const held = await bucket.get(key);
    return held ? { mimeType: held.contentType.split(";")[0].trim(), bytes: held.bytes } : null;
  }
  const m = row.screenshots?.[n]?.match(STORED_DATA_URL);
  return m ? { mimeType: m[1], bytes: Buffer.from(m[2], "base64") } : null;
}

/** How the row's own copy has always been read (more lenient than a move). */
const STORED_DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;
