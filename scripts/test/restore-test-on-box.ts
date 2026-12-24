// The restore test (scripts/hetzner/restore-test-on-box.sh) with Postgres
// faked: it uses only a database it made itself and always drops it, and an
// old, missing or broken backup fails (redesign PRD R19.5).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.join(__dirname, "../hetzner/restore-test-on-box.sh");
const SCRATCH = /^loki_restore_test_\d{14}_\d+$/;

function run(opts: { ageHours?: number; restore?: "ok" | "fails"; rows?: "t" | "f" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "restore-test-"));
  const bin = path.join(dir, "bin");
  const backups = path.join(dir, "pg");
  const log = path.join(dir, "calls");
  fs.mkdirSync(bin);
  fs.mkdirSync(backups);
  fs.writeFileSync(log, "");
  const stub = (name: string, body: string) =>
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  stub("sudo", 'shift 2; exec "$@"'); // sudo -u postgres <cmd>
  for (const name of ["createdb", "dropdb"]) stub(name, `echo "${name} $*" >> "${log}"`);
  stub(
    "pg_restore",
    `echo "pg_restore $*" >> "${log}"; cat > /dev/null; echo "a row: secret@example.com" >&2; exit ${opts.restore === "fails" ? 1 : 0}`,
  );
  stub("psql", `echo "psql $*" >> "${log}"; echo ${opts.rows ?? "t"}`);
  // Another database's dump beside it, newer: it is not Loki's.
  fs.writeFileSync(path.join(backups, "loki_other-20261224-023000.dump"), "x");
  if (opts.ageHours !== undefined) {
    const dump = path.join(backups, "loki-20261224-023000.dump");
    fs.writeFileSync(dump, "dump");
    const at = Date.now() / 1000 - opts.ageHours * 3600;
    fs.utimesSync(dump, at, at);
  }
  const res = spawnSync("bash", [SCRIPT], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BACKUPS: backups, PG_DATA: dir },
  });
  const calls = fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: res.status, out: res.stdout + res.stderr, calls };
}

const names = (calls: string[]) =>
  calls.map((call) => call.match(/(?:-d |createdb |dropdb --if-exists )(\S+)/)?.[1] ?? call);

// A good backup: restored, read, dropped, and only the scratch database touched.
const good = run({ ageHours: 5 });
assert.equal(good.status, 0, good.out);
assert.match(good.out, /PASS/);
assert.match(good.calls.at(-1)!, /^dropdb --if-exists loki_restore_test_/);
assert.equal(new Set(names(good.calls)).size, 1, "one database");
assert.match(names(good.calls)[0]!, SCRATCH);

// A restore that breaks, or one with nothing in it, fails and still cleans up.
for (const bad of [run({ ageHours: 5, restore: "fails" }), run({ ageHours: 5, rows: "f" })]) {
  assert.notEqual(bad.status, 0);
  assert.doesNotMatch(bad.out, /PASS/);
  assert.doesNotMatch(bad.out, /secret@example/, "the log is public: no row in it");
  assert.match(bad.calls.at(-1)!, /^dropdb --if-exists loki_restore_test_/);
}

// No backup, or an old one: it says so and makes no database at all.
for (const [none, why] of [
  [run({}), /there is no backup of Loki/],
  [run({ ageHours: 60 }), /older than 30 h/],
] as const) {
  assert.notEqual(none.status, 0);
  assert.match(none.out, why);
  assert.deepEqual(none.calls, []);
}
console.log("restore-test-on-box: ok");
