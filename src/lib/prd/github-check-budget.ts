/** Bound anonymous GitHub evidence reads across all Loki app processes. */
const WINDOW_MS = 60 * 60_000;
const MAX_READS = 10;
const CACHE_MS = 24 * WINDOW_MS;
const MAX_CACHED = 1000;

type Result = { commit: string; passed: true } | null;
type Check = (commit: string) => Promise<Result>;
type Permit = () => Promise<boolean>;

/** Cache both positive receipts and misses, and collapse concurrent reads of a commit. */
export function createGithubCheckReader(
  check: Check,
  permit: Permit,
  now: () => number = Date.now,
) {
  const cache = new Map<string, { value: Result; until: number }>();
  const pending = new Map<string, Promise<Result>>();
  // A page can ask for hundreds of commits at once. Once the shared budget
  // refuses, briefly suppress further counter writes from this process rather
  // than flooding Postgres with requests that must also be refused.
  let permitQueue: Promise<void> = Promise.resolve();
  let deniedUntil = 0;
  async function takePermit(): Promise<boolean> {
    let release!: () => void;
    const previous = permitQueue;
    permitQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      if (now() < deniedUntil) return false;
      const allowed = await permit().catch(() => false);
      if (!allowed) deniedUntil = now() + 1_000;
      return allowed;
    } finally {
      release();
    }
  }
  return async (commit: string): Promise<Result> => {
    const entry = cache.get(commit);
    if (entry && entry.until > now()) return entry.value;
    const existing = pending.get(commit);
    if (existing) return existing;
    const work = (async () => {
      // Failure to reach the shared counter is not permission to consume the
      // public IP's allowance. Do not cache a denied permit: it can recover.
      if (!(await takePermit())) return null;
      const value = await check(commit).catch(() => null);
      if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
      cache.set(commit, { value, until: now() + CACHE_MS });
      return value;
    })();
    pending.set(commit, work);
    try {
      return await work;
    } finally {
      pending.delete(commit);
    }
  };
}

export async function permitGithubEvidenceRead(): Promise<boolean> {
  const { hitActionRateLimit } = await import("@/db/queries/action-rate-limits");
  return hitActionRateLimit("prd:github-evidence", MAX_READS, WINDOW_MS);
}
