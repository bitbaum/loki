// Loki's metrics export for the owner's admin (lib/admin-metrics; redesign
// PRD 9.2, R16): the shape, "null is missing, never zero", and its door.
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { requireAdminMetricsAuth } from "../../src/lib/admin-metrics/auth";
import {
  ADMIN_METRICS_SCHEMA,
  appRow,
  buildExport,
  validateExport,
  type AdminMetricsFacts,
} from "../../src/lib/admin-metrics/export";

const facts = (over: Partial<AdminMetricsFacts> = {}): AdminMetricsFacts => ({
  now: new Date("2026-12-11T00:00:00Z"),
  from: new Date("2026-11-11T00:00:00Z"),
  to: new Date("2026-12-11T00:00:00Z"),
  active: { d1: 2, d7: 5, d30: 9 },
  signups: 4,
  signupsPaying: 1,
  customersByPlan: { starter: 2, pro: 1 },
  mrrGross: 87,
  currency: "CHF",
  callsByProvider: { groq: 640, openrouter: 55 },
  ...over,
});

// The shape every product exports, and Finance's own checks pass on it.
const full = buildExport(facts());
assert.equal(full.schema, ADMIN_METRICS_SCHEMA);
assert.equal(full.app, "loki");
assert.deepEqual(validateExport(full as unknown as Record<string, unknown>), []);
assert.deepEqual(full.users, {
  active_1d: 2,
  active_7d: 5,
  active_30d: 9,
  signups: 4,
  signup_to_paid_rate: 0.25,
});
assert.deepEqual(full.revenue.customers_by_plan, { starter: 2, pro: 1 });
assert.equal(full.revenue.mrr_gross, 87);

// What Loki does not record is null, never zero.
for (const missing of [
  full.revenue.mrr_net,
  full.revenue.stripe_fees,
  full.revenue.refunds,
  full.revenue.churned_customers,
  full.revenue.churn_rate,
  full.ai_cost.total,
  full.ai_cost.by_plan,
  full.budget,
  full.reliability.by_provider!.groq!.failures,
]) {
  assert.equal(missing, null);
}
assert.equal(full.reliability.by_provider!.groq!.calls, 640);

// A read that failed leaves its figures null: an outage is not "0 customers".
const blind = buildExport(
  facts({
    active: null,
    signups: null,
    signupsPaying: null,
    customersByPlan: null,
    mrrGross: null,
    callsByProvider: null,
  }),
);
assert.deepEqual(blind.users, {
  active_1d: null,
  active_7d: null,
  active_30d: null,
  signups: null,
  signup_to_paid_rate: null,
});
assert.equal(blind.revenue.customers_by_plan, null);
assert.equal(blind.revenue.mrr_gross, null);
assert.equal(blind.reliability.by_provider, null);
assert.deepEqual(validateExport(blind as unknown as Record<string, unknown>), []);
// Nobody signed up: the rate is not 0 of 0.
assert.equal(buildExport(facts({ signups: 0, signupsPaying: 0 })).users.signup_to_paid_rate, null);
// Prices in another currency are not converted at a rate nobody chose.
assert.equal(buildExport(facts({ currency: "USD" })).revenue.mrr_gross, null);

// The admin's row: paying is the sum per plan; unknown stays unknown.
assert.deepEqual(appRow(full), {
  app: "loki",
  active_30d: 9,
  signups: 4,
  paying: 3,
  mrr_net: null,
  ai_cost: null,
  failure_rate: null, // failures are not counted, so no rate is made up from calls alone
  plans_over_cap: [],
});
assert.equal(appRow(blind).paying, null, "no reading is not zero paying");
const withFailures = structuredClone(full);
withFailures.reliability.by_provider = {
  groq: { calls: 900, failures: 90, rate_limited: null, fallback_used: null },
  openrouter: { calls: 100, failures: 19, rate_limited: null, fallback_used: null },
};
assert.equal(appRow(withFailures).failure_rate, 10.9);

// Finance's checks refuse a wrong schema, a missing part and another currency.
assert.deepEqual(validateExport({ ...full, schema: "v0" }), ["schema"]);
const { budget: _budget, ...noBudget } = full;
void _budget;
assert.deepEqual(validateExport(noBudget), ["missing budget"]);
assert.deepEqual(validateExport({ ...full, currency: "EUR" }), ["currency must be CHF"]);

// The door: 404 without the token, with a wrong one, and while none is set.
const ask = (token?: string) =>
  new NextRequest("https://loki.example/api/admin/metrics", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
const saved = process.env.ADMIN_METRICS_TOKEN;
try {
  delete process.env.ADMIN_METRICS_TOKEN;
  assert.equal(requireAdminMetricsAuth(ask("anything"))?.status, 404, "not set: closed");
  process.env.ADMIN_METRICS_TOKEN = "s3cret-token";
  assert.equal(requireAdminMetricsAuth(ask())?.status, 404);
  assert.equal(requireAdminMetricsAuth(ask("wrong-token!"))?.status, 404);
  assert.equal(requireAdminMetricsAuth(ask("s3cret-toke"))?.status, 404);
  assert.equal(requireAdminMetricsAuth(ask("s3cret-token")), null, "the token opens it");
} finally {
  if (saved === undefined) delete process.env.ADMIN_METRICS_TOKEN;
  else process.env.ADMIN_METRICS_TOKEN = saved;
}
console.log("admin-metrics-export: ok");
