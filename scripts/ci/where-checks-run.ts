/**
 * Where this repository's whole check runs: one setting, read by everything
 * that could start it (scripts/test-unit.ts, .husky/pre-push).
 *
 * `whole: "github"` means the pull request's check on GitHub is the one run.
 * A computer then runs only what was touched: one test file, the typecheck,
 * the linter. `whole: "here"` means GitHub is not available and a computer
 * runs everything.
 *
 * Why it is a file and a refusal, not a sentence in a guide: on 15 Dec 2026 a
 * session ran the whole suite and a build by hand on the owner's laptop for
 * 18 minutes, against the written rule, because nothing stopped it.
 */
import fs from "node:fs";
import path from "node:path";

export type WhereChecksRun = { whole: "github" | "here"; why?: string };

export function readSetting(root = process.cwd()): WhereChecksRun {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(root, "scripts", "ci", "where-checks-run.json"), "utf8"),
    ) as { whole?: unknown; why?: unknown };
    if (raw.whole === "github" || raw.whole === "here")
      return { whole: raw.whole, why: typeof raw.why === "string" ? raw.why : undefined };
  } catch {
    // No file, or unreadable: the old behaviour, everything may run here.
  }
  return { whole: "here" };
}

/**
 * Pure. Null when the whole suite may start in this place; otherwise the words
 * to print: what was refused, why, and exactly what to do instead.
 */
export function wholeSuiteRefusal(
  setting: WhereChecksRun,
  env: Record<string, string | undefined>,
): string | null {
  if (setting.whole !== "github") return null;
  // GitHub's own runner, or any CI: this is the one run.
  if (env.GITHUB_ACTIONS || env.CI) return null;
  const reason = (env.LOKI_WHOLE_SUITE_HERE ?? "").trim();
  if (reason.length >= 12) return null;
  return [
    "✗ The whole test suite does not run on this computer.",
    `  ${setting.why ?? "GitHub runs it on the pull request."}`,
    "",
    "  Do this instead:",
    "    npx tsx scripts/test/<the test for what you changed>.ts",
    "    pnpm exec tsc --noEmit -p .        and        pnpm exec eslint <files>",
    "    git push                            GitHub runs everything on the pull request",
    "",
    "  If GitHub is unavailable, say why and it runs here:",
    '    LOKI_WHOLE_SUITE_HERE="<the reason, in words>" pnpm run test:unit',
    '  To move the whole check to this computer for good: set "whole": "here"',
    "  in scripts/ci/where-checks-run.json.",
  ].join("\n");
}
