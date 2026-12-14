/**
 * The page-size ratchet (redesign PRD, R22; decided 14 Dec): a page may get
 * smaller or stay as it is; it may not grow past its measured size.
 *
 *   npx tsx scripts/ci/check-js-budget.ts .next            # compare with the baseline
 *   npx tsx scripts/ci/check-js-budget.ts .next --update   # write the baseline (a reviewed change)
 *
 * The baseline is docs/budgets/js-per-route.json: gzipped kB per page, from the
 * build output (scripts/ci/js-budget.ts says how). New pages are listed and
 * never fail; they join the baseline at the next --update. The proposed 200 kB
 * target is not enforced: every page already misses it, so the baseline is the
 * bar until the owner sets a number.
 */
import fs from "node:fs";
import path from "node:path";
import { compareToBaseline, measureBuild, toleranceKb } from "./js-budget";

const BASELINE = "docs/budgets/js-per-route.json";

type BaselineFile = { measured: string; unit: string; routes: Record<string, number> };

function main() {
  const args = process.argv.slice(2);
  const nextDir = args.find((a) => !a.startsWith("--"));
  const update = args.includes("--update");
  if (!nextDir || !fs.existsSync(path.join(nextDir, "build-manifest.json"))) {
    console.error(
      "usage: check-js-budget.ts <.next dir> [--update]   (run after `pnpm run build`)",
    );
    process.exit(2);
  }

  const now = measureBuild(nextDir);
  if (Object.keys(now).length === 0) {
    console.error("js-budget: no page manifests found in the build, so nothing was measured");
    process.exit(2);
  }

  if (update) {
    const file: BaselineFile = {
      measured: new Date().toISOString().slice(0, 10),
      unit: "gzipped kB of JavaScript a page loads (its files, its layouts' files and the app shell), from the build output",
      routes: now,
    };
    fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
    fs.writeFileSync(BASELINE, `${JSON.stringify(file, null, 2)}\n`);
    console.log(`js-budget: baseline written for ${Object.keys(now).length} pages (${BASELINE})`);
    return;
  }

  if (!fs.existsSync(BASELINE)) {
    console.error(`js-budget: no baseline at ${BASELINE}; create one with --update`);
    process.exit(2);
  }
  const baseline = (JSON.parse(fs.readFileSync(BASELINE, "utf8")) as BaselineFile).routes;
  const verdict = compareToBaseline(baseline, now);

  for (const g of verdict.grew) {
    console.error(
      `✗ ${g.route}: ${g.was} kB -> ${g.now} kB (+${(g.now - g.was).toFixed(1)}; allowed +${toleranceKb(g.was).toFixed(1)})`,
    );
  }
  if (verdict.added.length)
    console.log(`  new pages, not yet in the baseline: ${verdict.added.length}`);
  if (verdict.gone.length)
    console.log(`  pages in the baseline that are gone: ${verdict.gone.length}`);
  if (verdict.shrank.length) {
    console.log(`  ${verdict.shrank.length} page(s) got smaller; lower the baseline with --update`);
  }
  if (verdict.grew.length) {
    console.error(
      `js-budget: ${verdict.grew.length} page(s) send more JavaScript than their baseline. Make them smaller, or, if the growth is wanted, say why in the pull request and run --update.`,
    );
    process.exit(1);
  }
  console.log(`js-budget: ok (${Object.keys(now).length} pages, none grew past its baseline)`);
}

main();
