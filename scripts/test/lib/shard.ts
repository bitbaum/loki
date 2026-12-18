/**
 * Which share of the suite one run takes: UNIT_SHARD="2/3" is shard 2 of 3, every
 * third file of the sorted list starting with the second. CI runs three of these
 * at once on three machines. A pure split: the shards together cover every file
 * exactly once (scripts/test/unit-shards.ts proves it). No spec = everything.
 */
export function shardOf(all: readonly string[], spec: string | undefined): string[] {
  if (!spec) return [...all];
  const m = /^(\d+)\/(\d+)$/.exec(spec);
  const i = m ? Number(m[1]) : 0;
  const n = m ? Number(m[2]) : 0;
  if (!m || n < 1 || i < 1 || i > n) {
    throw new Error(`UNIT_SHARD must look like "2/3" (shard 2 of 3), got "${spec}"`);
  }
  return all.filter((_, idx) => idx % n === i - 1);
}
