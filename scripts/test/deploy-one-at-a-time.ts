/**
 * Two installs from two machines never touch the server at once
 * (scripts/hetzner/box-lock.sh). Runs the real function twice, with an `ssh`
 * that runs the command here, and reads the order things happened in.
 *
 * Run: npx tsx scripts/test/deploy-one-at-a-time.ts
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "box-lock-"));
const log = join(dir, "log");
const bash = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();

// `ssh <options> host "<command>"`: the last word is the command.
writeFileSync(join(dir, "ssh"), `#!${bash}\nexec ${bash} -c "\${@: -1}"\n`);
chmodSync(join(dir, "ssh"), 0o755);

const install = (name: string, seconds: number, wait = 20) =>
  new Promise<number>((done) => {
    const child = spawn(
      bash,
      [
        "-c",
        `set -euo pipefail; source ${resolve("scripts/hetzner/box-lock.sh")}
         hold_box_lock root@server loki || exit 7
         echo "${name} in" >> ${log}; sleep ${seconds}; echo "${name} out" >> ${log}`,
      ],
      {
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          LOKI_BOX_LOCK_DIR: dir,
          LOKI_BOX_LOCK_WAIT: String(wait),
        },
        stdio: "ignore",
      },
    );
    child.on("close", (code) => done(code ?? 1));
  });

async function main() {
  try {
    writeFileSync(log, "");
    assert.deepEqual(await Promise.all([install("a", 1), install("b", 1)]), [0, 0]);
    const lines = readFileSync(log, "utf8").trim().split("\n");
    assert.equal(lines.length, 4);
    assert.equal(lines[0]!.split(" ")[0], lines[1]!.split(" ")[0], `one after the other: ${lines}`);

    // One that cannot get in says so and changes nothing.
    writeFileSync(log, "");
    const long = install("long", 3);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(await install("late", 0, 1), 7);
    assert.equal(await long, 0);
    assert.equal(readFileSync(log, "utf8").trim(), "long in\nlong out");

    // The lock is taken before the first step that changes the server.
    const script = readFileSync("scripts/deploy-hetzner.sh", "utf8");
    const held = script.indexOf('hold_box_lock "$HOST" loki');
    assert.ok(held > 0 && held < script.indexOf("hetzner/apply-schema.sh"), "before the database");
    console.log("✓ two installs never run on the server at once");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
