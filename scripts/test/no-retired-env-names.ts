// The COCKPIT_ environment names were retired on 2026-12-14 (the box's env files,
// units and processes and the laptop's set none). Nothing may read them again:
// a read of a name nobody sets is a silent second spelling of a setting.
// sync-agent-runtime-config.py is the one exception: it runs on other people's
// agent machines, which may still export the old names.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const READS = [
  /process\.env\.COCKPIT_/,
  /env\[`COCKPIT_/,
  /\$\{COCKPIT_/,
  /\$\{!?legacy/,
  /"COCKPIT_[A-Z_]+"/,
];
const SKIP_DIRS = new Set(["node_modules", ".next", "test"]);
const SKIP_FILES = new Set(["sync-agent-runtime-config.py", "no-retired-env-names.ts"]);

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(p);
    } else if (!SKIP_FILES.has(name)) yield p;
  }
}

const offenders: string[] = [];
for (const root of ["src", "scripts", "next.config.ts"]) {
  const files = statSync(root).isDirectory() ? [...walk(root)] : [root];
  for (const f of files) {
    if (!/\.(ts|tsx|mjs|js|sh)$/.test(f) && !f.includes("fleet-register-check")) continue;
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (READS.some((r) => r.test(line))) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
      });
  }
}
assert.deepEqual(offenders, [], `a retired COCKPIT_ name is read again:\n${offenders.join("\n")}`);

console.log("no-retired-env-names: ok");
