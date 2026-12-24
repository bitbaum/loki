/** R16.1: the screens read Loki through one file, and the parts under it know no product. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { buildExport, validateExport } from "../../src/lib/admin-metrics/export";

const now = new Date("2026-01-31T00:00:00Z");
const other = buildExport(
  {
    now,
    from: new Date("2026-01-01T00:00:00Z"),
    to: now,
    active: null,
    signups: 1,
    signupsPaying: 0,
    customersByPlan: {},
    mrrGross: 0,
    currency: "CHF",
    callsByProvider: null,
  },
  "an-invented-shop",
);
assert.equal(other.app, "an-invented-shop");
assert.deepEqual(validateExport(other as unknown as Record<string, unknown>), []);

const page = readFileSync("src/app/(app)/admin/[[...screen]]/page.tsx", "utf8");
for (const direct of [
  "@/lib/admin/business-model",
  "@/lib/admin-metrics/load",
  "@/config/plans",
  "@/lib/oc-pay",
  "@/lib/auth/signup-gate",
])
  assert.ok(!page.includes(`"${direct}"`), `the page reads ${direct} through the adapter`);
for (const file of readdirSync("src/lib/business"))
  assert.doesNotMatch(
    readFileSync(`src/lib/business/${file}`, "utf8"),
    /from "@\/(config|db|lib\/(?!business))/,
    `${file} knows no product`,
  );
console.log("business-adapter: ok");
