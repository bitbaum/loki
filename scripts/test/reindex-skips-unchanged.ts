/**
 * The knowledge reindex embeds only chunks that are new or changed.
 * Run: npx tsx scripts/test/reindex-skips-unchanged.ts
 *
 * 2026-11-09: loki-reindex ran into its 15-minute TimeoutStartSec with no
 * error. Every run re-embedded every chunk for every user, including ~630
 * identical essay chunks per user, and eight users in it was cut off.
 * upsertKnowledgeBatch now compares each chunk with the stored md5 for the
 * same source and only embeds the ones that differ.
 *
 * 2026-12-24: it was cut off again. A new account's essays were all embedded
 * again, and nothing was written until the last page, so every night started
 * from zero. Essays are now copied and pages are written as they come.
 */
import { createHash } from "node:crypto";

// postgres() connects lazily: this test never issues a query.
process.env.DATABASE_URL ??= "postgres://unused:unused@127.0.0.1:1/unused";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
const key = (t: string, id: string) => `${t}\u0000${id}`;

async function main() {
  const { partitionByStoredChunk } = await import("../../src/db/queries/knowledge-embeddings");
  type Item = Parameters<typeof partitionByStoredChunk>[0][number];
  const essay: Item = { sourceType: "thought", sourceId: "thought:a#0", chunk: "Essay: A\nsame" };
  const log: Item = {
    sourceType: "dev_log",
    sourceId: "p:devlog",
    chunk: "Dev log for p:\nnew line",
  };
  const fresh: Item = { sourceType: "goal", sourceId: "goal:1", chunk: "Goal: ship" };

  const stored = new Map([
    [key("thought", "thought:a#0"), md5("Essay: A\nsame")],
    [key("dev_log", "p:devlog"), md5("Dev log for p:\nold line")],
  ]);
  const { unchanged, changed } = partitionByStoredChunk([essay, log, fresh], stored);

  check("a chunk whose text matches the stored md5 is not re-embedded", () => {
    assert(unchanged.length === 1 && unchanged[0] === essay, "the unchanged essay must be skipped");
  });
  check("an edited chunk and a new chunk are embedded", () => {
    assert(
      changed.length === 2 && changed.includes(log) && changed.includes(fresh),
      "the changed dev log and the new goal must be embedded",
    );
  });
  check("the same text under another source is not treated as stored", () => {
    const other: Item = { ...essay, sourceType: "repo_doc" };
    assert(
      partitionByStoredChunk([other], stored).changed.length === 1,
      "the match must be per (source_type, source_id)",
    );
  });
  check("an empty index embeds everything", () => {
    assert(partitionByStoredChunk([essay, log], new Map()).changed.length === 2, "nothing stored");
  });

  // The real upsertKnowledgeBatch against a fake database and embed server.
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const { db } = await import("../../src/db");
  const { upsertKnowledgeBatch } = await import("../../src/db/queries/knowledge-embeddings");
  process.env.EMBEDDINGS_BASE_URL = "http://embeddings.test";
  const dialect = new PgDialect();
  type Stored = { source_type: string; source_id: string; chunk_md5: string };
  let mine: Stored[] = [];
  let essayVectors: Array<{ chunk_md5: string; embedding: string }> = [];
  let essayLookups: unknown[][] = [];
  let steps: string[] = [];
  let failAtPage = Infinity;
  // No preferences row: indexing is allowed.
  (db as unknown as { select: unknown }).select = () => {
    throw new Error("no preferences in this test");
  };
  (db as unknown as { execute: unknown }).execute = async (q: never) => {
    const { sql: text, params } = dialect.sqlToQuery(q);
    if (/DISTINCT ON/.test(text)) {
      essayLookups.push(params);
      return essayVectors.filter((v) => params.includes(v.chunk_md5));
    }
    if (/^\s*SELECT/.test(text)) return mine;
    steps.push(/INSERT/.test(text) ? `write ${params[2]}` : `refresh ${params[3]}`);
    return [];
  };
  let pages = 0;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] };
    if (++pages >= failAtPage) throw new Error("killed");
    steps.push(`embed ${input.length}`);
    return new Response(
      JSON.stringify({ data: input.map((_, index) => ({ index, embedding: [0.5] })) }),
    );
  }) as typeof fetch;
  const reset = () => {
    mine = [];
    essayVectors = [];
    essayLookups = [];
    steps = [];
    pages = 0;
    failAtPage = Infinity;
  };

  reset();
  mine = [{ source_type: "thought", source_id: "thought:a#0", chunk_md5: md5(essay.chunk) }];
  const n1 = await upsertKnowledgeBatch("u", [essay, log]);
  check("upsertKnowledgeBatch embeds only the changed partition", () => {
    assert(n1 === 2, `landed ${n1}`);
    assert(
      steps.join(",") === "refresh thought:a#0,embed 1,write p:devlog",
      `steps were ${steps.join(",")}`,
    );
  });

  reset();
  essayVectors = [{ chunk_md5: md5(essay.chunk), embedding: "[0.1]" }];
  const n2 = await upsertKnowledgeBatch("new-account", [essay]);
  check("an essay another account has indexed is copied, not embedded", () => {
    assert(n2 === 1 && steps.join(",") === "write thought:a#0", `steps were ${steps.join(",")}`);
  });

  reset();
  essayVectors = [{ chunk_md5: md5(log.chunk), embedding: "[0.1]" }];
  await upsertKnowledgeBatch("u", [log, essay]);
  check("a person's own text is never looked up across accounts", () => {
    assert(
      essayLookups.length === 1 && !essayLookups[0].includes(md5(log.chunk)),
      "only essay hashes may be looked up",
    );
    assert(steps.includes("embed 2"), `steps were ${steps.join(",")}`);
  });

  reset();
  failAtPage = 3;
  const many: Item[] = Array.from({ length: 40 }, (_, i) => ({
    sourceType: "repo_doc",
    sourceId: `d${i}`,
    chunk: `doc ${i}`,
  }));
  const n3 = await upsertKnowledgeBatch("u", many);
  check("each page is written before the next is embedded", () => {
    assert(steps[0] === "embed 16" && steps[17] === "embed 16", `steps were ${steps.join(",")}`);
    assert(n3 === 32, `a failed last page must keep the first two, kept ${n3}`);
  });
  console.log(`\n${passed} passed`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
