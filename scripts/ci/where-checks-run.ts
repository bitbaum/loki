/**
 * Where this repository's whole check runs: one setting, read by everything
 * that could start it (scripts/test-unit.ts, .husky/pre-push).
 *
 * `whole: "github"` means the pull request's check on GitHub is the one run.
 * A computer then runs only what was touched: one test file, the typecheck,
 * the linter. `whole: "here"` means GitHub is not available and a computer
 * runs everything; with `machine`, only the computer of that name does.
 * Loki changes the file from the project's settings, through a pull request
 * (src/lib/checks-place.ts; PRD compute-continuity R949).
 *
 * Why it is a file and a refusal, not a sentence in a guide: on 15 Dec 2026 a
 * session ran the whole suite and a build by hand on the owner's laptop for
 * 18 minutes, against the written rule, because nothing stopped it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type WhereChecksRun = { whole: "github" | "here"; machine?: string; why?: string };

export function readSetting(root = process.cwd()): WhereChecksRun {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(root, "scripts", "ci", "where-checks-run.json"), "utf8"),
    ) as { whole?: unknown; machine?: unknown; why?: unknown };
    if (raw.whole === "github" || raw.whole === "here")
      return {
        whole: raw.whole,
        machine: raw.whole === "here" && typeof raw.machine === "string" ? raw.machine : undefined,
        why: typeof raw.why === "string" ? raw.why : undefined,
      };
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
  host: string = os.hostname(),
): string | null {
  const elsewhere = setting.machine !== undefined && setting.machine !== host;
  if (setting.whole !== "github" && !elsewhere) return null;
  // GitHub's own runner, or any CI: this is the one run.
  if (env.GITHUB_ACTIONS || env.CI) return null;
  const reason = (env.LOKI_WHOLE_SUITE_HERE ?? "").trim();
  if (reason.length >= 12) return null;
  const runs = elsewhere ? `It runs on ${setting.machine}.` : "GitHub runs it on the pull request.";
  return [
    "✗ The whole test suite does not run on this computer.",
    `  ${setting.why ?? runs}`,
    "",
    "  Do this instead:",
    "    npx tsx scripts/test/<the test for what you changed>.ts",
    "    pnpm exec tsc --noEmit -p .        and        pnpm exec eslint <files>",
    "    git push                            GitHub runs everything on the pull request",
    "",
    "  If that is not possible, say why and it runs here:",
    '    LOKI_WHOLE_SUITE_HERE="<the reason, in words>" pnpm run test:unit',
    "  To move the whole check for good: the project's settings in Loki, or",
    "  scripts/ci/where-checks-run.json.",
  ].join("\n");
}
