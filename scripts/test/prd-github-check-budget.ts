import assert from "node:assert/strict";
import { createGithubCheckReader } from "@/lib/prd/github-check-budget";

async function main() {
  let clock = 0;
  let permits = 0;
  let reads = 0;
  let allowed = true;
  const reader = createGithubCheckReader(
    async (commit) => {
      reads++;
      await Promise.resolve();
      return { commit, passed: true };
    },
    async () => {
      permits++;
      return allowed;
    },
    () => clock,
  );
  const [a, b] = await Promise.all([reader("a"), reader("a")]);
  assert.deepEqual(a, { commit: "a", passed: true });
  assert.deepEqual(b, a);
  assert.equal(reads, 1);
  assert.equal(permits, 1);
  await reader("a");
  assert.equal(reads, 1);
  allowed = false;
  assert.equal(await reader("b"), null);
  assert.equal(reads, 1);
  allowed = true;
  assert.deepEqual(await reader("b"), { commit: "b", passed: true });
  clock += 24 * 60 * 60_000;
  await reader("a");
  assert.equal(reads, 3);
  const unavailable = createGithubCheckReader(
    async () => {
      throw new Error("must not read");
    },
    async () => {
      throw new Error("database unavailable");
    },
  );
  assert.equal(await unavailable("c"), null);
  console.log("prd-github-check-budget: ok");
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
