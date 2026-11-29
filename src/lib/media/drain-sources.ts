/**
 * The three places Postgres held pictures, as the drain (drain.ts) moves them.
 * Each `move` writes and verifies in the bucket first (putVerified), then sets
 * the key and drops the bytes in ONE conditional UPDATE: a row whose bytes
 * changed or went meanwhile is simply not touched.
 */
import { and, asc, count, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { conversationImages } from "@/db/schema/conversation-images";
import { pendingCommands } from "@/db/schema/pending-commands";
import { siteFeedback } from "@/db/schema/site-feedback";
import { carriesBytes, parkAttachments } from "./command-images";
import type { DrainRow, DrainSource } from "./drain";
import { chatImageKey, feedbackShotKey, parseImageDataUrl, putVerified } from "./objects";
import { opaqueName } from "./r2";

const FROM_START = "00000000-0000-0000-0000-000000000000";

type ChatRow = DrainRow & {
  userId: string;
  conversationId: string;
  mimeType: string;
  data: Buffer;
};

export const chatImagesSource: DrainSource<ChatRow> = {
  name: "chat-images",
  async remaining() {
    const [r] = await db
      .select({ n: count() })
      .from(conversationImages)
      .where(isNotNull(conversationImages.data));
    return r?.n ?? 0;
  },
  async batch(after, limit) {
    const rows = await db
      .select({
        id: conversationImages.id,
        userId: conversationImages.userId,
        conversationId: conversationImages.conversationId,
        mimeType: conversationImages.mimeType,
        data: conversationImages.data,
      })
      .from(conversationImages)
      .where(
        and(isNotNull(conversationImages.data), gt(conversationImages.id, after ?? FROM_START)),
      )
      .orderBy(asc(conversationImages.id))
      .limit(limit);
    return rows.flatMap((r) => (r.data ? [{ ...r, data: r.data, bytes: r.data.length }] : []));
  },
  async move(row, bucket) {
    const key = chatImageKey(row.userId, row.conversationId, row.id, row.mimeType);
    await putVerified(bucket, key, row.data, row.mimeType);
    await db
      .update(conversationImages)
      .set({ objectKey: key, data: null })
      .where(and(eq(conversationImages.id, row.id), isNotNull(conversationImages.data)));
    return "moved";
  },
};

type FeedbackRow = DrainRow & { userId: string; screenshots: string[] };

export const feedbackScreenshotsSource: DrainSource<FeedbackRow> = {
  name: "feedback-screenshots",
  async remaining() {
    const [r] = await db
      .select({ n: count() })
      .from(siteFeedback)
      .where(isNotNull(siteFeedback.screenshots));
    return r?.n ?? 0;
  },
  async batch(after, limit) {
    const rows = await db
      .select({
        id: siteFeedback.id,
        userId: siteFeedback.userId,
        screenshots: siteFeedback.screenshots,
      })
      .from(siteFeedback)
      .where(and(isNotNull(siteFeedback.screenshots), gt(siteFeedback.id, after ?? FROM_START)))
      .orderBy(asc(siteFeedback.id))
      .limit(limit);
    return rows.map((r) => {
      const screenshots = r.screenshots ?? [];
      return {
        id: r.id,
        userId: r.userId,
        screenshots,
        bytes: screenshots.reduce((n, s) => n + Math.floor((s.length * 3) / 4), 0),
      };
    });
  },
  async move(row, bucket) {
    const parsed = row.screenshots.map(parseImageDataUrl);
    if (parsed.some((p) => p === null)) return "skip";
    const keys: string[] = [];
    for (const [i, p] of parsed.entries()) {
      // The same key on every attempt, so a retry finds what the last one wrote.
      const key = feedbackShotKey(row.userId, p!.mimeType, opaqueName(`feedback:${row.id}:${i}`));
      await putVerified(bucket, key, p!.bytes, p!.mimeType);
      keys.push(key);
    }
    await db
      .update(siteFeedback)
      .set({ screenshotKeys: keys.length > 0 ? keys : null, screenshots: null })
      .where(
        and(
          eq(siteFeedback.id, row.id),
          sql`${siteFeedback.screenshots} = ${JSON.stringify(row.screenshots)}::jsonb`,
        ),
      );
    return "moved";
  },
};

type CommandRow = DrainRow & { userId: string; payload: Record<string, unknown> };

const HOLDS_BYTES = sql`jsonb_path_exists(${pendingCommands.payload}, '$.attachments[*].dataBase64')`;

export const commandAttachmentsSource: DrainSource<CommandRow> = {
  name: "command-attachments",
  async remaining() {
    const [r] = await db
      .select({ n: count() })
      .from(pendingCommands)
      .where(and(isNotNull(pendingCommands.executedAt), HOLDS_BYTES));
    return r?.n ?? 0;
  },
  async batch(after, limit) {
    // Only commands that have RUN: one still waiting is read by a runner
    // that needs the bytes (lib/media/command-images.ts).
    const rows = await db
      .select({
        id: pendingCommands.id,
        userId: pendingCommands.userId,
        payload: pendingCommands.payload,
      })
      .from(pendingCommands)
      .where(
        and(
          isNotNull(pendingCommands.executedAt),
          HOLDS_BYTES,
          gt(pendingCommands.id, after ?? FROM_START),
        ),
      )
      .orderBy(asc(pendingCommands.id))
      .limit(limit);
    return rows.map((r) => {
      const payload = (r.payload ?? {}) as Record<string, unknown>;
      return {
        id: r.id,
        userId: r.userId,
        payload,
        bytes: Math.floor((JSON.stringify(payload.attachments ?? []).length * 3) / 4),
      };
    });
  },
  async move(row, bucket) {
    if (!carriesBytes(row.payload)) return "skip";
    const parked = await parkAttachments(bucket, row.userId, row.id, row.payload);
    await db
      .update(pendingCommands)
      .set({ payload: parked.payload })
      .where(
        and(
          eq(pendingCommands.id, row.id),
          isNotNull(pendingCommands.executedAt),
          sql`${pendingCommands.payload} = ${JSON.stringify(row.payload)}::jsonb`,
        ),
      );
    return "moved";
  },
};

export const DRAIN_SOURCES: readonly DrainSource[] = [
  chatImagesSource,
  feedbackScreenshotsSource,
  commandAttachmentsSource,
] as readonly DrainSource[];
