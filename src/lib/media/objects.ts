/**
 * What Loki's private pictures are called in the bucket, and the one way any
 * of them is written when a copy elsewhere is about to be dropped: write,
 * read back, compare, and only then say it is held.
 *
 * Keys are relative (lib/media/r2.ts adds the private prefix) and grouped by
 * owner, so deleting a chat or an account deletes its pictures by prefix
 * without asking the database which ones there were.
 */
import { createHash, randomUUID } from "node:crypto";
import { plainError, type MediaBucket, type MediaHead } from "./r2";

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

const ext = (mimeType: string) => EXT[mimeType.toLowerCase()] ?? "bin";

export const chatPrefix = (userId: string, conversationId?: string) =>
  `chat/${userId}/${conversationId ? `${conversationId}/` : ""}`;
export const feedbackPrefix = (userId: string) => `feedback/${userId}/`;
export const commandPrefix = (userId: string) => `commands/${userId}/`;

/** A chat picture: its row id is a random uuid, known only to its owner. */
export const chatImageKey = (
  userId: string,
  conversationId: string,
  imageId: string,
  mimeType: string,
) => `${chatPrefix(userId, conversationId)}${imageId}.${ext(mimeType)}`;

/** A report's screenshot. A fresh uuid each, so the key says nothing about the row. */
export const feedbackShotKey = (userId: string, mimeType: string, id: string = randomUUID()) =>
  `${feedbackPrefix(userId)}${id}.${ext(mimeType)}`;

/** A screenshot a command carried to an agent, kept once the command has run. */
export const commandImageKey = (
  userId: string,
  commandId: string,
  attachmentId: string,
  mimeType: string,
) => `${commandPrefix(userId)}${commandId}/${attachmentId}.${ext(mimeType)}`;

/** Every prefix an account's pictures live under: what deleting the account deletes. */
export const accountPrefixes = (userId: string) => [
  chatPrefix(userId),
  feedbackPrefix(userId),
  commandPrefix(userId),
];

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/** A screenshot data URL the ingest accepts, as bytes; null for anything else. */
export function parseImageDataUrl(value: string): { mimeType: string; bytes: Buffer } | null {
  const m = DATA_URL.exec(value);
  if (!m) return null;
  const bytes = Buffer.from(m[2], "base64");
  // Only a data URL that comes back exactly is moved: the bucket must hold
  // what the column held, not Node's lenient reading of it.
  if (bytes.length === 0 || bytes.toString("base64") !== m[2]) return null;
  return { mimeType: m[1], bytes };
}

export const toDataUrl = (bytes: Buffer, mimeType: string) =>
  `data:${mimeType};base64,${bytes.toString("base64")}`;

const md5 = (bytes: Buffer) => createHash("md5").update(bytes).digest("hex");

/** Whether the bucket's object is these bytes: same length, same type, same MD5 where the ETag is one. */
export function holds(head: MediaHead | null, bytes: Buffer, contentType: string): boolean {
  if (!head) return false;
  if (head.length !== bytes.length) return false;
  if ((head.contentType ?? "").split(";")[0].trim().toLowerCase() !== contentType.toLowerCase())
    return false;
  const etag = (head.etag ?? "").replace(/"/g, "");
  return !/^[0-9a-f]{32}$/i.test(etag) || etag.toLowerCase() === md5(bytes);
}

/**
 * Write the object unless the bucket already holds exactly it, then read it
 * back. Throws unless the bucket provably holds these bytes: the caller drops
 * its own copy only after this returns.
 */
export async function putVerified(
  bucket: MediaBucket,
  key: string,
  bytes: Buffer,
  contentType: string,
): Promise<void> {
  let head = await bucket.head(key);
  if (!holds(head, bytes, contentType)) {
    await bucket.put(key, bytes, contentType);
    head = await bucket.head(key);
  }
  if (!holds(head, bytes, contentType)) {
    throw new Error(
      `${key}: the bucket holds ${head ? `${head.length} bytes of ${head.contentType}` : "nothing"} after writing ${bytes.length} bytes of ${contentType}`,
    );
  }
}

/**
 * A NEW picture into the bucket. Answers the key when the bucket took it,
 * null when there is no bucket or it would not take it: the caller then keeps
 * the bytes where it always did, and the drain moves them later. The PUT
 * carries Content-MD5, which the bucket checks, so a 200 is the bytes sent.
 */
export async function placeNew(
  bucket: MediaBucket | null,
  key: string,
  bytes: Buffer,
  contentType: string,
): Promise<string | null> {
  if (!bucket) return null;
  try {
    await bucket.put(key, bytes, contentType);
    return key;
  } catch (e) {
    console.warn("[media] kept in the database instead:", key, plainError(e));
    return null;
  }
}

/**
 * Read a picture: the bucket first, then the copy the row still holds. Null
 * when neither has it; throws only when the bucket failed and there is no
 * copy to fall back to (the caller answers "try again", not "not found").
 */
export async function readPicture(
  bucket: MediaBucket | null,
  objectKey: string | null | undefined,
  fallback: Buffer | null | undefined,
): Promise<Buffer | null> {
  if (objectKey && bucket) {
    try {
      const held = await bucket.get(objectKey);
      if (held) return held.bytes;
    } catch (e) {
      if (!fallback) throw e;
    }
  }
  return fallback ?? null;
}
