/**
 * Starts the picture drain (drain.ts) once per process, from
 * src/instrumentation.ts. Off unless this deployment has a bucket AND a
 * database, and off with IMAGE_DRAIN=0 (read before every batch).
 */
import postgres from "postgres";
import { getDatabaseDirectUrl, getDatabasePoolUrl } from "@/lib/db-url";
import {
  drainStatus,
  runDrain,
  updateDrainStatus,
  type DrainLock,
  type DrainOptions,
} from "./drain";
import { mediaBucket, mediaSettings, plainError } from "./r2";

const LOCK_NAME = "loki:image-drain";

/** Whether the drain may run at all in this environment. Pure; tested. */
export function drainWanted(env: Record<string, string | undefined> = process.env): boolean {
  if (env.IMAGE_DRAIN?.trim() === "0") return false;
  if (!mediaSettings(env)) return false;
  return Boolean(env.DATABASE_URL?.trim() || env.DATABASE_POOL_URL?.trim());
}

const DEFAULTS: Omit<DrainOptions, "enabled" | "sleep" | "log"> = {
  batchRows: 10,
  // ~2 MB/s: well under the box's uplink, so a visitor never notices it.
  bytesPerSecond: 2_000_000,
  pauseMs: 1_000,
  firstBackoffMs: 30_000,
  maxBackoffMs: 30 * 60_000,
  idleMs: 60 * 60_000,
};

const globalForDrain = globalThis as unknown as {
  __lokiDrainStarted?: boolean;
  __lokiDrainLockClient?: ReturnType<typeof postgres>;
};

/**
 * A transaction-scoped advisory lock on its own one-connection client: it
 * never takes a slot from the app's pool, it works behind a transaction
 * pooler, and it cannot outlive the batch it guards.
 */
export const advisoryLock: DrainLock = async (fn) => {
  const client = (globalForDrain.__lokiDrainLockClient ??= postgres(
    getDatabaseDirectUrl() ?? getDatabasePoolUrl(),
    { max: 1, idle_timeout: 60 },
  ));
  return client.begin(async (tx) => {
    const [row] = await tx<{ acquired: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${LOCK_NAME}, 0)) AS acquired
    `;
    if (!row?.acquired) return { acquired: false as const };
    return { acquired: true as const, value: await fn() };
  }) as never;
};

export function startImageDrain(): void {
  if (globalForDrain.__lokiDrainStarted) return;
  if (!drainWanted()) {
    updateDrainStatus({ state: "off" });
    return;
  }
  const bucket = mediaBucket();
  if (!bucket) return;
  globalForDrain.__lokiDrainStarted = true;
  updateDrainStatus({ state: "waiting" });
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());
  void (async () => {
    // Let the server finish starting and serve its first requests first.
    await sleep(60_000);
    const { DRAIN_SOURCES } = await import("./drain-sources");
    const ended = await runDrain(bucket, DRAIN_SOURCES, advisoryLock, {
      ...DEFAULTS,
      enabled: () => process.env.IMAGE_DRAIN?.trim() !== "0",
      sleep,
      log: (line) => console.log(`[image-drain] ${line}`),
    });
    console.log(`[image-drain] ended: ${ended}`);
  })().catch((e) => {
    globalForDrain.__lokiDrainStarted = false;
    updateDrainStatus({ state: "stopped", lastError: plainError(e) });
    console.warn("[image-drain] stopped:", plainError(e));
  });
}

/** For /api/health: whether there is a bucket, and what the drain has done. No keys, no addresses. */
export function mediaHealth() {
  const s = mediaSettings();
  return {
    bucket: Boolean(s),
    ownPrivateBucket: Boolean(process.env.MEDIA_PRIVATE_S3_BUCKET?.trim()),
    drain: drainStatus(),
  };
}
