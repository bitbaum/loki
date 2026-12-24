/**
 * Loki's numbers for the owner's unified admin, in the shape every product
 * exports them (redesign PRD 9.2; schema `bitbaum.admin-metrics/v1`, written
 * by Finance in its admin build spec).
 *
 * The rule of the schema: **null is missing, never zero**. A figure Loki does
 * not record (fees, refunds, churn, the cost of AI in francs) is null, so the
 * admin shows "not live yet" and leaves it out of totals. Pure: `buildExport`
 * is given facts already read; `validateExport` and `appRow` are the same
 * checks and the same aggregation Finance's script makes.
 */
export const ADMIN_METRICS_SCHEMA = "bitbaum.admin-metrics/v1";

export type AdminMetricsExport = {
  schema: typeof ADMIN_METRICS_SCHEMA;
  app: string;
  generated_at: string;
  currency: "CHF";
  period: { from: string; to: string };
  users: {
    active_1d: number | null;
    active_7d: number | null;
    active_30d: number | null;
    signups: number | null;
    signup_to_paid_rate: number | null;
  };
  revenue: {
    customers_by_plan: Record<string, number> | null;
    mrr_gross: number | null;
    mrr_net: number | null;
    stripe_fees: number | null;
    refunds: number | null;
    churned_customers: number | null;
    churn_rate: number | null;
  };
  ai_cost: {
    total: number | null;
    by_plan: Record<
      string,
      {
        cost: number | null;
        users: number | null;
        pct_of_price: number | null;
        over_cap: boolean | null;
      }
    > | null;
    over_allowance: string[] | null;
  };
  reliability: {
    by_provider: Record<
      string,
      {
        calls: number | null;
        failures: number | null;
        rate_limited: number | null;
        fallback_used: number | null;
      }
    > | null;
  };
  budget: {
    rule: string | null;
    limit: number | null;
    spent_30d: number | null;
    openrouter: { balance: number | null; limit: number | null } | null;
  } | null;
};

/** What Loki can read today. Anything absent here is null in the export. */
export type AdminMetricsFacts = {
  now: Date;
  from: Date;
  to: Date;
  /** Accounts that sent a prompt or a chat message in the last 1, 7 and 30 days. */
  active: { d1: number; d7: number; d30: number } | null;
  /** Accounts created in the period. */
  signups: number | null;
  /** Of those, how many pay now. */
  signupsPaying: number | null;
  /** Paying accounts per plan: a settled pass in force. Hand-granted plans are not in it. */
  customersByPlan: Record<string, number> | null;
  /** Monthly price of those plans, summed; null when the read failed. */
  mrrGross: number | null;
  /** The plans' currency; revenue is only exported when it is CHF. */
  currency: string;
  /** Calls to each AI vendor in the last 30 days, from the usage ledger. */
  callsByProvider: Record<string, number> | null;
};

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

export function buildExport(facts: AdminMetricsFacts, app = "loki"): AdminMetricsExport {
  // Revenue in another currency is not converted here: a rate nobody chose
  // would be an invented number. It is left null.
  const chf = facts.currency === "CHF";
  return {
    schema: ADMIN_METRICS_SCHEMA,
    app,
    generated_at: facts.now.toISOString(),
    currency: "CHF",
    period: { from: facts.from.toISOString(), to: facts.to.toISOString() },
    users: {
      active_1d: facts.active?.d1 ?? null,
      active_7d: facts.active?.d7 ?? null,
      active_30d: facts.active?.d30 ?? null,
      signups: facts.signups,
      signup_to_paid_rate:
        facts.signups && facts.signupsPaying !== null
          ? round(facts.signupsPaying / facts.signups, 4)
          : null,
    },
    revenue: {
      customers_by_plan: facts.customersByPlan,
      mrr_gross: chf ? facts.mrrGross : null,
      // Fees, refunds and churn are not recorded by Loki: passes are paid on
      // OrangeCat's rail, and nothing here reads its fees.
      mrr_net: null,
      stripe_fees: null,
      refunds: null,
      churned_customers: null,
      churn_rate: null,
    },
    // The usage ledger counts tokens and calls, not francs.
    ai_cost: { total: null, by_plan: null, over_allowance: null },
    reliability: {
      by_provider: facts.callsByProvider
        ? Object.fromEntries(
            Object.entries(facts.callsByProvider).map(([provider, calls]) => [
              provider,
              // Failures, rate limits and fallbacks are not kept per vendor.
              { calls, failures: null, rate_limited: null, fallback_used: null },
            ]),
          )
        : null,
    },
    budget: null,
  };
}

/** The same checks as Finance's `validate_export`: an empty list is valid. */
export function validateExport(d: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (d.schema !== ADMIN_METRICS_SCHEMA) errors.push("schema");
  for (const key of [
    "app",
    "generated_at",
    "currency",
    "period",
    "users",
    "revenue",
    "ai_cost",
    "reliability",
    "budget",
  ]) {
    if (!(key in d)) errors.push(`missing ${key}`);
  }
  if (d.currency !== undefined && d.currency !== null && d.currency !== "CHF")
    errors.push("currency must be CHF");
  return errors;
}

/**
 * One app's row as the admin shows it, the same aggregation as Finance's
 * `build_apps`: paying is the sum of customers per plan, the failure rate is
 * failures over calls. A missing input gives null, never a zero.
 */
export function appRow(d: AdminMetricsExport): {
  app: string;
  active_30d: number | null;
  signups: number | null;
  paying: number | null;
  mrr_net: number | null;
  ai_cost: number | null;
  failure_rate: number | null;
  plans_over_cap: string[];
} {
  let calls = 0;
  let failures = 0;
  let haveReliability = false;
  for (const p of Object.values(d.reliability.by_provider ?? {})) {
    if (p.calls === null) continue;
    haveReliability = true;
    calls += p.calls;
    failures += p.failures ?? 0;
  }
  // A failure rate needs failures to have been counted at all.
  const failuresKnown = Object.values(d.reliability.by_provider ?? {}).some(
    (p) => p.failures !== null,
  );
  const customers = d.revenue.customers_by_plan;
  return {
    app: d.app,
    active_30d: d.users.active_30d,
    signups: d.users.signups,
    paying: customers === null ? null : Object.values(customers).reduce((n, c) => n + c, 0),
    mrr_net: d.revenue.mrr_net,
    ai_cost: d.ai_cost.total,
    failure_rate:
      haveReliability && failuresKnown && calls > 0 ? round((failures / calls) * 100, 1) : null,
    plans_over_cap: Object.entries(d.ai_cost.by_plan ?? {})
      .filter(([, plan]) => plan.over_cap === true)
      .map(([plan]) => plan),
  };
}
