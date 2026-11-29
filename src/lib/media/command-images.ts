/**
 * Screenshots a command carried to an agent (pending_commands.payload
 * `attachments`, lib/agent-attachments.ts).
 *
 * While a command waits for a runner it carries its images as base64, and it
 * keeps doing so: the runners that read it (the box runner, the desktop Fleet
 * Runner on someone's laptop, installed versions included) hold no bucket
 * credentials and only understand `dataBase64`. Once the command has RUN, the
 * runner has written the files where the agent is, and the bytes in the row
 * are dead weight: the drain moves them into the bucket and leaves the key.
 * Retry sends a failed command again verbatim, so it puts the bytes back
 * first (`withAttachmentBytes`).
 */
import { commandImageKey, putVerified } from "./objects";
import { mediaBucket, type MediaBucket } from "./r2";

type Attachment = {
  id: string;
  name: string;
  mimeType: string;
  dataBase64?: string;
  objectKey?: string;
};

const attachmentsOf = (payload: unknown): Attachment[] | null => {
  const list = (payload as { attachments?: unknown } | null)?.attachments;
  return Array.isArray(list) ? (list as Attachment[]) : null;
};

/** Whether a payload still carries image bytes. */
export function carriesBytes(payload: unknown): boolean {
  return (attachmentsOf(payload) ?? []).some((a) => typeof a?.dataBase64 === "string");
}

/**
 * The payload with every attachment's bytes in the bucket, verified, and
 * replaced by its key. Throws unless every one is provably held.
 */
export async function parkAttachments(
  bucket: MediaBucket,
  userId: string,
  commandId: string,
  payload: Record<string, unknown>,
): Promise<{ payload: Record<string, unknown>; bytes: number }> {
  const list = attachmentsOf(payload) ?? [];
  let total = 0;
  const parked: Attachment[] = [];
  for (const a of list) {
    if (typeof a?.dataBase64 !== "string") {
      parked.push(a);
      continue;
    }
    const bytes = Buffer.from(a.dataBase64, "base64");
    const key = commandImageKey(userId, commandId, a.id, a.mimeType);
    await putVerified(bucket, key, bytes, a.mimeType);
    total += bytes.length;
    const { dataBase64: _bytes, ...rest } = a;
    parked.push({ ...rest, objectKey: key });
  }
  return { payload: { ...payload, attachments: parked }, bytes: total };
}

/**
 * The payload as a runner can read it: every parked attachment's bytes back
 * from the bucket. One that cannot be read is left out (the prompt then says
 * that screenshot could not be delivered) rather than failing the retry.
 */
export async function withAttachmentBytes<T>(
  payload: T,
  bucket: MediaBucket | null = mediaBucket(),
): Promise<T> {
  const list = attachmentsOf(payload);
  if (!list || !list.some((a) => a?.objectKey && typeof a.dataBase64 !== "string")) return payload;
  const back: Attachment[] = [];
  for (const a of list) {
    if (typeof a?.dataBase64 === "string") {
      const { objectKey: _key, ...rest } = a;
      back.push(rest);
      continue;
    }
    const held = a?.objectKey && bucket ? await bucket.get(a.objectKey).catch(() => null) : null;
    if (!held) continue;
    const { objectKey: _key, ...rest } = a;
    back.push({ ...rest, dataBase64: held.bytes.toString("base64") });
  }
  const { attachments: _old, ...rest } = payload as Record<string, unknown>;
  return (back.length > 0 ? { ...rest, attachments: back } : rest) as T;
}
