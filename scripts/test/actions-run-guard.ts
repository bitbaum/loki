/**
 * The Actions run guard counts runs that did work, warns, and changes nothing.
 * Until 23 Dec 2026 it switched Actions off for the whole organisation, and it
 * counted skipped and cancelled runs toward that.
 * Run: npx tsx scripts/test/actions-run-guard.ts (needs jq, as CI has)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = "scripts/ci/actions-run-guard.sh";
const dir = mkdtempSync(join(tmpdir(), "run-guard-"));
const calls = join(dir, "calls");
const notes = join(dir, "notes");
const data = join(dir, "data");
mkdirSync(data);

// `gh api <path> [--paginate] --jq <filter>` over files: one file per page,
// the first only without --paginate, as gh does.
const bin = (name: string, body: string) => {
  writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}`);
  chmodSync(join(dir, name), 0o755);
};
bin(
  "gh",
  `echo $* >>"${calls}"
path="$2"; filter=""; pages=1
while [ $# -gt 0 ]; do
  case "$1" in --jq) filter="$2" ;; --paginate) pages=99 ;; esac
  shift
done
case "$path" in
  /orgs/*/repos*) name=repos ;;
  /repos/*) name=$(echo "$path" | cut -d/ -f4) ;;
esac
[ -e "${data}/$name.broken" ] && exit 1
i=1
while [ "$i" -le "$pages" ] && [ -e "${data}/$name.$i.json" ]; do
  jq -r "$filter" "${data}/$name.$i.json" || exit 1
  i=$((i + 1))
done
`,
);
bin("notify-send", `printf '%s\\n' "$*" >>"${notes}"\n`);

type Run = { status: string; conclusion: string | null; event?: string };
const done = (n: number, conclusion = "success", event = "push"): Run[] =>
  Array.from({ length: n }, () => ({ status: "completed", conclusion, event }));
const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

function guard(repos: Record<string, Run[] | "broken">, env: Record<string, string> = {}) {
  for (const path of [calls, notes, data]) rmSync(path, { recursive: true, force: true });
  mkdirSync(data);
  const names = Object.keys(repos).map((name) => ({ name, archived: false }));
  writeFileSync(
    join(data, "repos.1.json"),
    JSON.stringify([...names, { name: "old", archived: true }]),
  );
  for (const [name, runs] of Object.entries(repos)) {
    if (runs === "broken") {
      writeFileSync(join(data, `${name}.broken`), "");
      continue;
    }
    for (let page = 0; page * 100 < Math.max(1, runs.length); page++) {
      const slice = runs.slice(page * 100, (page + 1) * 100);
      writeFileSync(
        join(data, `${name}.${page + 1}.json`),
        JSON.stringify({
          total_count: runs.length,
          workflow_runs: slice.map((run, i) => ({ id: page * 100 + i + 1, ...run })),
        }),
      );
    }
  }
  const r = spawnSync("bash", [SCRIPT], {
    env: {
      ...process.env,
      WARN_LEVELS: "",
      ...env,
      GH_BIN: join(dir, "gh"),
      PATH: `${dir}:${process.env.PATH}`,
    },
    encoding: "utf8",
  });
  // Whatever the count, every call is a plain read.
  for (const call of read(calls).split("\n").filter(Boolean))
    assert.match(call, /^api \/(orgs\/bitbaum\/repos|repos\/bitbaum\/[\w-]+\/actions\/runs)\?/);
  assert.doesNotMatch(read(calls), /permissions|-X|--method| -f |--input/);
  return { code: r.status, out: r.stdout, notes: read(notes) };
}

// Only runs that did work, over every page (250 runs are three).
let r = guard({
  loki: [
    ...done(250),
    ...done(66, "skipped", "workflow_run"),
    ...done(114, "cancelled"),
    { status: "queued", conclusion: null },
  ],
  heidi: [...done(8, "failure"), { status: "in_progress", conclusion: null }],
});
assert.equal(r.code, 0);
assert.match(r.out, /: 259 runs did work on /);
assert.doesNotMatch(r.out, /WARNING/);
assert.equal(r.notes, "", "below the first level: no notification");

// The levels: at 300, at 400, and nothing more above them.
const warns = (count: number, env = {}) => guard({ loki: done(count) }, env);
assert.doesNotMatch(warns(299).out, /WARNING/);
for (const [count, level] of [
  [300, 300],
  [399, 300],
  [400, 400],
  [975, 400],
]) {
  r = warns(count!);
  assert.equal(r.code, 0, `${count} runs is a warning, not a failure`);
  assert.match(r.out, new RegExp(`WARNING: ${count} .*\\(warning level ${level}\\)`));
  assert.equal(r.notes.trim().split("\n").length, 1, "one notification");
  assert.match(r.notes, /Most: loki /);
}
assert.match(warns(12, { WARN_LEVELS: "10 20" }).out, /warning level 10\)/);
assert.equal(warns(1, { WARN_LEVELS: "many" }).code, 1, "a level that is no number is refused");
// The old limit does nothing.
assert.doesNotMatch(warns(100, { LIMIT: "5" }).out, /WARNING/);

// The five busiest repositories, by runs that did work.
r = guard({
  a: done(10),
  b: done(100),
  c: [...done(5), ...done(300, "skipped")],
  d: done(90),
  e: done(80),
  f: done(70),
  quiet: [],
});
assert.match(r.out, /Most: b 100, d 90, e 80, f 70, a 10\.$/m);

// A repository that cannot be read is not a zero, and the rest still warn.
r = guard({ loki: done(300), heidi: "broken" });
assert.equal(r.code, 1);
assert.match(r.out, /unread repositories: 1/);
assert.match(r.out, /WARNING: 300/);

// No code path can change a setting: not in this run, not in any other branch.
const code = readFileSync(SCRIPT, "utf8").replace(/^\s*#.*$/gm, "");
assert.doesNotMatch(code, /permissions|enabled_repositories|\bLIMIT\b|-X\b|--method|\bPUT\b/);
assert.equal(code.match(/"\$GH"/g)?.length, 2, "two calls: the repositories and their runs");

rmSync(dir, { recursive: true, force: true });
console.log("actions-run-guard: counts work, warns, changes nothing");
