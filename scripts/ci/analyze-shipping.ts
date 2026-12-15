/**
 * The analyzer, from a terminal: where a repository's shipping time went.
 *
 *   npx tsx scripts/ci/analyze-shipping.ts [owner/repo] [--days=7] [--json]
 *
 * Reads GitHub with the `gh` sign-in on this machine and prints the same
 * report the Compute page shows (lib/analyzer). Reads only.
 */
import { execFileSync } from "node:child_process";
import { analyze, span } from "../../src/lib/analyzer/findings";
import { githubFetcher, readChanges } from "../../src/lib/analyzer/github";

async function main() {
  const args = process.argv.slice(2);
  const repo = args.find((a) => !a.startsWith("--")) ?? "bitbaum/loki";
  const days = Number(args.find((a) => a.startsWith("--days="))?.slice(7) ?? 7);
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  const window = { from: from.toISOString(), to: to.toISOString() };
  const token = execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  const { changes, isPrivate } = await readChanges(githubFetcher(token), repo, window);
  const report = analyze(changes, { repo, isPrivate, ...window });
  if (args.includes("--json")) return console.log(JSON.stringify(report, null, 2));

  const n = report.numbers;
  console.log(`${repo}, last ${days} days`);
  console.log(
    `  ${n.opened} changes opened, ${n.merged} merged, ${n.closedUnmerged} closed without merging, ${n.stillOpen} open`,
  );
  if (n.medianOpenToMergeSeconds !== null)
    console.log(`  opened to merged, median: ${span(n.medianOpenToMergeSeconds)}`);
  console.log(
    `  ${n.runs} runs, ${span(n.runSeconds)} of run time, ${span(n.thrownAwaySeconds)} with no result` +
      (n.runSeconds ? ` (${Math.round((100 * n.thrownAwaySeconds) / n.runSeconds)}%)` : ""),
  );
  for (const f of report.findings) {
    console.log(`\n• ${f.headline}`);
    console.log(`  ${f.detail}`);
    console.log(`  Fix: ${f.fix}`);
    if (f.changes.length)
      console.log(
        `  ${f.changes
          .slice(0, 12)
          .map((c) => `#${c.number}`)
          .join(" ")}`,
      );
  }
  console.log("\nNot covered:");
  for (const line of report.notMeasured) console.log(`  - ${line}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
