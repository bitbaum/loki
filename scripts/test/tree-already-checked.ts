import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "tree-checked-"));
const fake = join(dir, "gh");
writeFileSync(
  fake,
  `#!/usr/bin/env bash
case "$2" in
  */pulls) echo headsha ;;
  */statuses) echo "$VERDICT" ;;
  */commits/aaaaaaaaaaaa) echo "$TESTED_TREE" ;;
  *) echo tree-on-main ;;
esac
`,
);
chmodSync(fake, 0o755);

const ask = (VERDICT: string, TESTED_TREE: string) =>
  spawnSync("bash", ["scripts/ci/tree-already-checked.sh", "o/r", "mainsha"], {
    env: { ...process.env, GH_BIN: fake, VERDICT, TESTED_TREE },
    encoding: "utf8",
  }).stdout.trim();

const passed = "GitHub check passed on merge aaaaaaaaaaaa";
assert.equal(ask(passed, "tree-on-main"), "true", "the same files are not checked twice");
assert.equal(ask(passed, "older-tree"), "false", "main moved: check the combination");
assert.equal(ask("forge verify passed", "tree-on-main"), "false", "no GitHub verdict: check");
assert.equal(ask("", "tree-on-main"), "false", "no verdict at all: check");
rmSync(dir, { recursive: true, force: true });
console.log("tree-already-checked: skips only a tree GitHub already passed");
