import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "run-guard-"));
const fake = join(dir, "gh");
const paused = join(dir, "paused");
writeFileSync(
  fake,
  `#!/usr/bin/env bash
case "$*" in
  *"-X PUT"*) echo "$*" >"${paused}" ;;
  */orgs/*/repos*) printf 'one\\ntwo\\n' ;;
  */repos/bitbaum/two/*) [ -n "$BROKEN" ] && exit 1; echo "$COUNT" ;;
  *) echo "$COUNT" ;;
esac
`,
);
chmodSync(fake, 0o755);

const run = (count: number, broken = "") => {
  rmSync(paused, { force: true });
  const r = spawnSync("bash", ["scripts/ci/actions-run-guard.sh"], {
    env: {
      ...process.env,
      GH_BIN: fake,
      LIMIT: "500",
      COUNT: String(count),
      BROKEN: broken,
      DISPLAY: "",
      DBUS_SESSION_BUS_ADDRESS: "",
    },
    encoding: "utf8",
  });
  return { code: r.status, paused: existsSync(paused) };
};

assert.deepEqual(run(250), { code: 0, paused: false }, "500 runs is at the limit, not over");
assert.deepEqual(run(251), { code: 2, paused: true }, "502 runs switches Actions off");
assert.deepEqual(
  run(10, "1"),
  { code: 1, paused: false },
  "an unreadable repository fails the check",
);
rmSync(dir, { recursive: true, force: true });
console.log("actions-run-guard: pauses above the limit only");
