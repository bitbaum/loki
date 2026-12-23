// GitHub hid the bitbaum organisation on 2026-11-15, after its workflow runs had
// grown from about 100 a day to about 2,100. These are the limits we told GitHub
// support we would hold, checked here so a new workflow cannot quietly drop one.
// The daily run count is watched by scripts/ci/actions-run-guard.sh, not this file.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = ".github/workflows";
// Disabled on GitHub since 2026-11-19; other tests still read it.
const RETIRED = new Set(["auto-merge.yml"]);

export function broken(name: string, text: string): string[] {
  const out: string[] = [];
  const lines = text.split("\n").filter((l) => !/^\s*#/.test(l));
  const jobsAt = lines.indexOf("jobs:");
  const jobs: { id: string; body: string[] }[] = [];
  for (const line of lines.slice(jobsAt + 1)) {
    const id = /^ {2}([\w-]+):\s*$/.exec(line)?.[1];
    if (id) jobs.push({ id, body: [] });
    else jobs.at(-1)?.body.push(line);
  }
  const head = lines.slice(0, jobsAt);
  const reusableOnly =
    head.some((l) => /^ {2}workflow_call:/.test(l)) &&
    !head.some((l) => /^ {2}(push|pull_request|schedule|workflow_dispatch):/.test(l));

  if (!jobs.length) out.push(`${name}: no jobs found`);
  for (const { id, body } of jobs) {
    const has = (key: string) => body.some((l) => l.startsWith(`    ${key}:`));
    // A job that calls a reusable workflow takes its limits from that file.
    if (has("uses")) continue;
    if (!has("timeout-minutes")) out.push(`${name}: job "${id}" has no timeout-minutes`);
    if (!reusableOnly && !has("concurrency") && !head.includes("concurrency:"))
      out.push(`${name}: job "${id}" is in no concurrency group`);
  }
  if (head.some((l) => /^ {2}workflow_run:/.test(l)))
    out.push(`${name}: chained with workflow_run`);
  for (const l of head) {
    const minute = /cron:\s*["']?([^\s"']+)/.exec(l)?.[1];
    if (minute && !/^\d+$/.test(minute)) out.push(`${name}: scheduled more often than hourly`);
  }
  return out;
}

// The check must be able to fail.
assert.deepEqual(
  broken(
    "x.yml",
    'on:\n  workflow_run:\n  schedule:\n    - cron: "*/5 * * * *"\njobs:\n  a:\n    runs-on: x\n',
  ),
  [
    'x.yml: job "a" has no timeout-minutes',
    'x.yml: job "a" is in no concurrency group',
    "x.yml: chained with workflow_run",
    "x.yml: scheduled more often than hourly",
  ],
);

const offenders = readdirSync(DIR)
  .filter((f) => f.endsWith(".yml") && !RETIRED.has(f))
  .flatMap((f) => broken(f, readFileSync(join(DIR, f), "utf8")));
assert.deepEqual(offenders, [], `\n${offenders.join("\n")}`);
// Ops workflows started by hand, in bursts: the same run asked for twice is one
// run. Only a run that reads may be cancelled for its repeat; a write cut off
// halfway can leave the box half changed, so the job's own lock never cancels.
const DEBOUNCED = [
  "accountkit-supabase",
  "accountkit-switch",
  "app-secrets",
  "box-doctor",
  "box-usage",
  "builder-agents",
  "disk-cleanup",
  "grubenv-repair",
  "loki-switches",
  "sealed-builds",
];
for (const name of DEBOUNCED) {
  const text = readFileSync(join(DIR, `${name}.yml`), "utf8");
  const inputs = /^    inputs:\n([\s\S]*?)\n(?=\S)/m.exec(text)![1]!;
  const group = /^concurrency:\n  group: (.+)\n  cancel-in-progress: \$\{\{ (.+) \}\}$/m.exec(text);
  assert.ok(group, `${name}: no group per input`);
  assert.ok(group[1]!.startsWith(`once-${name}-`), `${name}: the group names its workflow`);
  for (const [, input] of inputs.matchAll(/^      (\w+):/gm))
    assert.ok(
      group[1]!.includes("${{ inputs." + input + " }}"),
      `${name}: "${input}" is not in the group`,
    );
  assert.match(group[2]!, /^!?inputs\.\w+( [!=]= '\w+')?$/, `${name}: cancels by input only`);
  assert.match(text, /^    concurrency:\n      group: .+\n      cancel-in-progress: false$/m, name);
}
console.log("actions-promises: every workflow keeps its limits");
