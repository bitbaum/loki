/**
 * Moves the pictures Postgres still holds into the bucket, and empties the
 * columns that held them.
 *
 * Runs inside the app (src/instrumentation.ts → start-drain.ts), because
 * nobody runs commands on the box: only with a bucket and a database, never
 * with IMAGE_DRAIN=0. Slowly, in small batches, each batch under a Postgres
 * advisory lock so two instances never move the same rows. For each row it
 * writes the object (unless the bucket already holds exactly it), reads it
 * back with a HEAD (length, type, and the MD5 when the ETag is one), and only
 * then, in ONE statement, sets the key and nulls the bytes. Nothing is
 * dropped that the bucket does not provably hold. A failure backs off,
 * doubling to a cap, and the row is tried again on the next pass; a row that
 * cannot be moved as it is (a screenshot that is not a clean data URL) is
 * left exactly where it is.
 *
 * Same shape as Solon's photo drain (src/lib/places/photo-drain.ts there).
 * The bytes leave the columns; giving the space back (VACUUM FULL, then the
 * column drops) is the manual step in docs/infrastructure/media-storage.md.
 */
import { plainError, type MediaBucket } from "./r2";

export type DrainSourceName = "chat-images" | "feedback-screenshots" | "command-attachments";

export interface DrainRow {
  id: string;
  /** How many bytes moving it sends, for the bandwidth budget. */
  bytes: number;
}

/** One table whose pictures move, as the drain sees it. */
export interface DrainSource<R extends DrainRow = DrainRow> {
  name: DrainSourceName;
  /** Rows still holding bytes. */
  remaining(): Promise<number>;
  /** Up to `limit` rows holding bytes with an id after `after` (null: from the start), by id. */
  batch(after: string | null, limit: number): Promise<R[]>;
  /**
   * Into the bucket, verified, then out of the row in one statement.
   * "skip": it cannot be moved as it is, and is left untouched.
   * Throws when the bucket does not provably hold it: the row keeps its bytes.
   */
  move(row: R, bucket: MediaBucket): Promise<"moved" | "skip">;
}

/** Run `fn` holding the drain's lock, or answer that another instance holds it. */
export type DrainLock = <T>(
  fn: () => Promise<T>,
) => Promise<{ acquired: true; value: T } | { acquired: false }>;

export interface DrainOptions {
  batchRows: number;
  /** The bandwidth budget: a batch is followed by a pause long enough to keep under it. */
  bytesPerSecond: number;
  /** The least pause between batches. */
  pauseMs: number;
  firstBackoffMs: number;
  maxBackoffMs: number;
  /** How long to wait before looking again when nothing is left, or the lock is taken. */
  idleMs: number;
  /** Stop after this many passes (tests); unset, it runs for the life of the process. */
  maxPasses?: number;
  /** The kill switch, read before every batch. */
  enabled: () => boolean;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
}

export interface DrainSourceStatus {
  moved: number;
  movedBytes: number;
  failed: number;
  skipped: number;
  left: number | null;
}

export interface DrainStatus {
  state: "off" | "waiting" | "running" | "backoff" | "locked" | "idle" | "stopped";
  sources: Record<DrainSourceName, DrainSourceStatus>;
  lastError: string | null;
  updatedAt: string | null;
}

const blank = (): DrainSourceStatus => ({
  moved: 0,
  movedBytes: 0,
  failed: 0,
  skipped: 0,
  left: null,
});
const initial = (): DrainStatus => ({
  state: "off",
  sources: {
    "chat-images": blank(),
    "feedback-screenshots": blank(),
    "command-attachments": blank(),
  },
  lastError: null,
  updatedAt: null,
});

const store = globalThis as unknown as { __lokiImageDrain?: DrainStatus };

/** What the drain has done in this process: /api/health shows it (counts only, no keys). */
export const drainStatus = (): DrainStatus => (store.__lokiImageDrain ??= initial());
export const resetDrainStatus = () => void (store.__lokiImageDrain = undefined);

export function updateDrainStatus(
  patch: Partial<Omit<DrainStatus, "sources">>,
  source?: { name: DrainSourceName; patch: (s: DrainSourceStatus) => Partial<DrainSourceStatus> },
): void {
  const now = drainStatus();
  const sources = source
    ? {
        ...now.sources,
        [source.name]: { ...now.sources[source.name], ...source.patch(now.sources[source.name]) },
      }
    : now.sources;
  store.__lokiImageDrain = {
    ...now,
    ...patch,
    // Shown on the public /api/health: no account's ids in it.
    ...(patch.lastError
      ? {
          lastError: patch.lastError
            .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
            .replace(/[0-9a-f]{32,}/gi, "<hash>"),
        }
      : {}),
    sources,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Drains every source. Answers how it ended: "off" (the kill switch) or
 * "stopped" (maxPasses reached). Without maxPasses it never returns while
 * enabled: an empty source is looked at again every `idleMs`, because a row
 * written while the bucket could not be reached lands in the table.
 */
export async function runDrain(
  bucket: MediaBucket,
  sources: readonly DrainSource[],
  lock: DrainLock,
  o: DrainOptions,
): Promise<"off" | "stopped"> {
  let backoff = o.firstBackoffMs;
  const unmovable = new Set<string>();
  const wait = async (ms: number, state: DrainStatus["state"]) => {
    updateDrainStatus({ state });
    await o.sleep(ms);
  };

  for (let pass = 1; ; pass++) {
    let moved = 0;
    let failures = 0;
    let locked = false;

    for (const source of sources) {
      if (!o.enabled()) {
        updateDrainStatus({ state: "off" });
        return "off";
      }
      const left = await source.remaining().catch(() => null);
      updateDrainStatus({ state: "running" }, { name: source.name, patch: () => ({ left }) });
      if (left === 0) continue;

      let after: string | null = null;
      for (;;) {
        if (!o.enabled()) {
          updateDrainStatus({ state: "off" });
          return "off";
        }
        type Batch = { count: number; sent: number; last: string | null; error: unknown };
        let got: { acquired: true; value: Batch } | { acquired: false };
        try {
          got = await lock(async (): Promise<Batch> => {
            const rows = await source.batch(after, o.batchRows);
            let sent = 0;
            let last = after;
            let error: unknown = null;
            for (const row of rows) {
              last = row.id;
              const tag = `${source.name}:${row.id}`;
              if (unmovable.has(tag)) continue;
              try {
                if ((await source.move(row, bucket)) === "skip") {
                  unmovable.add(tag);
                  updateDrainStatus(
                    {},
                    { name: source.name, patch: (s) => ({ skipped: s.skipped + 1 }) },
                  );
                  o.log(`${tag} left in place: it cannot be moved as it is`);
                  continue;
                }
                sent += row.bytes;
                moved++;
                updateDrainStatus(
                  {},
                  {
                    name: source.name,
                    patch: (s) => ({
                      moved: s.moved + 1,
                      movedBytes: s.movedBytes + row.bytes,
                      left: s.left === null ? null : Math.max(0, s.left - 1),
                    }),
                  },
                );
              } catch (e) {
                // Stop this batch at the failed row; it is passed over until the next pass.
                error = e;
                o.log(`${tag} not moved (${plainError(e)})`);
                break;
              }
            }
            return { count: rows.length, sent, last, error };
          });
        } catch (e) {
          // The database (or the lock) failed, not one row: back off, then the next pass.
          failures++;
          updateDrainStatus({ lastError: plainError(e) });
          o.log(`${source.name}: batch failed (${plainError(e)})`);
          await wait(backoff, "backoff");
          backoff = Math.min(backoff * 2, o.maxBackoffMs);
          break;
        }

        if (!got.acquired) {
          locked = true;
          break;
        }
        const { count, sent, last, error } = got.value;
        if (count === 0) break;
        after = last;
        if (error) {
          failures++;
          updateDrainStatus(
            { lastError: plainError(error) },
            { name: source.name, patch: (s) => ({ failed: s.failed + 1 }) },
          );
          await wait(backoff, "backoff");
          backoff = Math.min(backoff * 2, o.maxBackoffMs);
        } else if (sent > 0) {
          backoff = o.firstBackoffMs;
        }
        await wait(Math.max(o.pauseMs, (sent / o.bytesPerSecond) * 1000), "running");
      }
      if (locked) break;
    }

    if (o.maxPasses !== undefined && pass >= o.maxPasses) {
      updateDrainStatus({ state: "stopped" });
      return "stopped";
    }
    if (locked) {
      o.log("another instance holds the drain lock; looking again later");
      await wait(o.idleMs, "locked");
    } else if (failures > 0) {
      o.log(`pass ${pass}: ${failures} failed; next pass in ${Math.round(backoff / 1000)} s`);
      await wait(backoff, "backoff");
      backoff = Math.min(backoff * 2, o.maxBackoffMs);
    } else if (moved === 0) {
      await wait(o.idleMs, "idle");
    }
  }
}
