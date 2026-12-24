// Runs every test that asks for a scratch database (R4). They skip politely
// without one, and for weeks they had none anywhere: twelve files printed SKIP,
// exited 0 and counted as passes. So they are found by themselves here, and one
// that still skips is a failure.
//
// Needs TEST_DATABASE_URL naming a migrated scratch database on this machine
// (src/lib/prd-build/scratch.ts). One after another: they share its rows.
// Run: pnpm run test:db:scratch
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isScratchDatabase } from "../src/lib/prd-build/scratch";

/** Needs more than the database, so it cannot run here. */
const ELSEWHERE: Record<string, string> = {
  "must-keep-working-live.ts": "needs the running app (LIVE_BASE) on the same database",
};
/** The rules of the guard itself: names scratch databases, uses none. */
const NOT_A_USER = new Set(["prd-scratch.ts"]);

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.error("TEST_DATABASE_URL must name a scratch database on this machine.");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "scripts", "test");
const files = readdirSync(dir)
  .filter((file) => file.endsWith(".ts") && !NOT_A_USER.has(file))
  .filter((file) => /\bisScratchDatabase\(/.test(readFileSync(join(dir, file), "utf8")))
  .sort();

const failed: string[] = [];
for (const file of files) {
  if (ELSEWHERE[file]) {
    console.log(`- ${file}: not run here, ${ELSEWHERE[file]}`);
    continue;
  }
  const run = spawnSync(join(root, "node_modules", ".bin", "tsx"), [join(dir, file)], {
    cwd: root,
    encoding: "utf8",
    timeout: 180_000,
  });
  const said = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  const skipped = /\bSKIP\b/.test(said);
  const ok = run.status === 0 && !skipped;
  console.log(`${ok ? "ok" : "FAILED"} ${file}`);
  if (ok) continue;
  failed.push(file);
  console.log(skipped ? "It skipped, although the database is there.\n" : "", said.slice(-6000));
}
if (files.length === 0) failed.push("no test asks for a scratch database: is the search broken?");
if (failed.length > 0) {
  console.error(`\n${failed.length} failed: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`\n${files.length} files found, all that can run here passed.`);
