import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";

async function main() {
  const key = `test:prd:github-evidence:${randomUUID()}`;
  const hour = 60 * 60_000;
  const now = new Date();
  const permits = await Promise.all(
    Array.from({ length: 24 }, () => hitActionRateLimit(key, 10, hour, now)),
  );
  assert.equal(permits.filter(Boolean).length, 10);
  assert.equal(await hitActionRateLimit(key, 10, hour, now), false);
  assert.equal(
    await hitActionRateLimit(key, 10, hour, new Date(now.getTime() + hour)),
    true,
  );
  console.log("prd-github-check-budget-db: ok");
}
main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
