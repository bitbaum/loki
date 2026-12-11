/**
 * The size of today's context packets (redesign PRD R21, first step), read
 * from the prompts Loki already keeps. It reads; it changes nothing, and it
 * prints no prompt's text, only sizes.
 *
 *   npx tsx scripts/prd-context-sizes.ts [days]   # default 30
 *
 * It reads the database the environment points at (DATABASE_URL). To measure
 * production it has to be run by whoever may read production; this build ran
 * it only against a scratch database.
 */
async function main() {
  const days = Math.max(1, Math.min(365, Number(process.argv[2] ?? 30) || 30));
  const { db } = await import("@/db");
  const { gte, sql } = await import("drizzle-orm");
  const { promptHistory } = await import("@/db/schema/prompt-history");
  const { packetSizes, packetSizesReport } = await import("@/lib/context-packet/sizes");

  const since = new Date(Date.now() - days * 24 * 3_600_000);
  const rows = await db
    .select({
      kind: promptHistory.intent,
      characters: sql<number>`char_length(coalesce(${promptHistory.resolvedPrompt}, ${promptHistory.customPrompt}, ''))::int`,
    })
    .from(promptHistory)
    .where(gte(promptHistory.dispatchedAt, since));
  console.log(packetSizesReport(packetSizes(rows), { days }));
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
