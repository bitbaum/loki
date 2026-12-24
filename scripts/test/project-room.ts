/**
 * The project cap holds at every door (lib/project-room.ts): a free account at
 * its cap is refused, another account's projects never count, and every file
 * that makes a project asks, or is the operator's alone.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

/** Makes projects without asking, each for a reason checked below. */
const OPERATOR_ONLY: Record<string, RegExp> = {
  "src/app/api/projects/create-with-github/route.ts": /isSiteOperator\(userId\)/,
  "src/lib/previews/create.ts": /isFleetInfrastructureAllowed\(userId\)/,
  // Runs on a person's own computer only.
  "src/app/api/project/bootstrap/route.ts": /isRuntimeAvailable\(\)/,
};

async function main() {
  const { roomOn } = await import("@/lib/project-room");
  const { getProjectLimit } = await import("@/lib/plan");
  const cap = getProjectLimit("free");
  assert.ok(Number.isFinite(cap));
  assert.equal(roomOn("free", cap).left, 0);
  assert.equal(roomOn("free", cap + 4).left, 0, "never negative");
  assert.equal(roomOn("free", cap - 1).left, 1);
  assert.equal(roomOn("pro", 10_000).left, Infinity);
  assert.match(roomOn("free", cap).refusal, new RegExp(`\\b${cap}\\b`));

  // The count is of the asking account's rows and no other's.
  const { countActiveProjects } = await import("@/db/queries/user-projects");
  assert.match(countActiveProjects.toString(), /userProjects\.userId,\s?userId\)/);

  let seen = 0;
  for (const dir of ["src/app/api", "src/lib"]) {
    for (const rel of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (!rel.endsWith(".ts")) continue;
      const file = path.posix.join(dir, rel);
      const src = readFileSync(file, "utf8");
      if (!/\b(?:createProject|createUserProject|upsertLocalUserProject)\(/.test(src)) continue;
      seen++;
      const need = OPERATOR_ONLY[file] ?? /\b(?:projectRefusal|projectRoom)\(/;
      assert.match(src, need, `${file} makes projects without asking for room`);
    }
  }
  assert.ok(seen >= 9, `only ${seen} files seen`);

  const metrics = readFileSync("src/app/api/metrics/route.ts", "utf8");
  assert.match(metrics, /isOperatorId\(userId\) \? getErrorLogMetrics\(\) : null/);
  const retire = readFileSync("src/app/api/projects/[id]/retire/route.ts", "utf8");
  assert.ok(
    retire.indexOf("isFleetInfrastructureAllowed(userId)") <
      retire.indexOf("await requestRetireSite("),
    "the server's sites are the operator's",
  );
  console.log(`project-room: ok (${seen} doors)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
