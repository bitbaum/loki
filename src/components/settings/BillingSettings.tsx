import { Bitcoin, Check, KeyRound, ListChecks } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { pricingBillingNote, PRICING_CURRENCY, PRICING_PLANS } from "@/config/plans";
import { OWN_MODEL_SETTINGS_PATH } from "@/lib/own-model-path";
import { currentPassNotice, passDaysLeft } from "@/lib/plan-pass";
import { aiTimeLeft } from "@/lib/plan-notice";
import { ProgressBar } from "@/components/ui/progress-bar";
import { planCheckoutPath } from "@/lib/plan-reservation";
import type { Plan } from "@/db/schema/users";
import { formatViewerDate } from "@/lib/dates";

const PLAN_LABEL = Object.fromEntries(PRICING_PLANS.map((p) => [p.key, p.name])) as Record<
  Plan,
  string
>;

/** One pass on the ledger, as the settings page shows it (dates as ISO strings). */
export type BillingGrantView = {
  id: string;
  plan: Plan;
  periodDays: number;
  expiresAt: string;
  createdAt: string;
  /** null = granted by hand (a trial, a pass paid outside the rail). */
  amountBtc: string | null;
};

export type BillingView = {
  plan: Plan;
  planStatus: string | null;
  /** When the current pass ends; null on free or an open-ended grant. */
  planExpiresAt: string | null;
  grants: BillingGrantView[];
  /** Bitcoin checkout per priced plan, when the OrangeCat pass exists. */
  payUrls: Partial<Record<Plan, string>>;
  /** What each paid plan costs now. From the page: a browser has no owner's changes. */
  prices: { key: Plan; name: string; priceMonthly: number }[];
  /** The plan this person reserved while payments are not open, if any. */
  reservedPlan: Plan | null;
  /** Engine time left on the plan's capped key, as OpenRouter counts it; null without one. */
  engine?: { limitUsd: number; remainingUsd: number; expiresAt: string | null } | null;
};

/** What a team will see here. Said as not live, never with a made-up figure. */
const NOT_LIVE_YET = [
  { title: "Hours on Loki Cloud", secondary: "How long your sessions ran there this month" },
  { title: "Seats", secondary: "Who is on the plan, and what each may do" },
  { title: "Shared AI time", secondary: "One amount for the team, with a cap for each person" },
];

/**
 * What plan you are on, how long it runs, how to buy more, and the record.
 *
 * Loki has no card rail and no merchant account: a paid plan is a time-boxed
 * PASS paid in Bitcoin on OrangeCat, granted here when the payment settles,
 * and reverted to free by the expiry cron when it lapses. So this screen is
 * built around a date, not a subscription: the pass, when it ends, the button
 * that buys the next month, and every pass that ever landed. A hand grant (a
 * trial, a month given for a bug found) shows on the same list — same
 * ledger, same shape.
 *
 * Both ways to run Loki are named here, because a person who only wants a
 * stronger model does not need a pass: their own key does that for free.
 *
 * No "use client": nothing here has state. It renders inside the client
 * SettingsTabs, so anything server-only (the pay URLs from env, the ledger)
 * arrives as props from the page.
 */
export function BillingSettings({
  plan,
  planStatus,
  planExpiresAt,
  grants,
  payUrls,
  prices: priced,
  reservedPlan,
  engine = null,
  operator = false,
}: BillingView & {
  /** The person who runs this Loki: no project limit, their own keys. Telling
   *  them "You are on Free — get more room" was wrong for them, and said the
   *  opposite of Settings → Projects, which shows no limit. */
  operator?: boolean;
}) {
  const buyable = priced.filter((p) => payUrls[p.key]);
  const expiry = planExpiresAt ? new Date(planExpiresAt) : null;
  const daysLeft = passDaysLeft(expiry);
  const notice = operator ? null : currentPassNotice({ plan, planExpiresAt, passes: grants });
  const time = engine ? aiTimeLeft(engine) : null;

  const planLine = (
    <>
      <span className="font-medium text-text-primary">{PLAN_LABEL[plan]}</span>
      {planStatus === "past_due" && (
        <span className="text-status-warning"> · payment past due</span>
      )}
      {expiry && daysLeft !== null && (
        <>
          {" · "}
          {daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : "ended"}, until{" "}
          {formatViewerDate(expiry)}
        </>
      )}
    </>
  );

  return (
    <section className="ui-settings-section">
      <Section title="Your plan">
        <p className="ui-settings-lede">
          {operator ? "You run this Loki. No limits apply." : <>You are on {planLine}</>}
        </p>
        {notice && (
          <div className="ui-callout-warning flex-col" role="status">
            <p>
              Your {PLAN_LABEL[notice.plan]} pass {notice.kind === "ending" ? "ends" : "ended"} on{" "}
              {formatViewerDate(notice.on)}.{" "}
              {notice.kind === "ending"
                ? "Then you are on Free, and everything you made stays."
                : "You are on Free now. Everything you made is still here."}
            </p>
            <a
              href={payUrls[notice.plan] ?? planCheckoutPath(notice.plan)}
              className="ui-btn-primary min-h-11"
            >
              {payUrls[notice.plan] ? "Get another month" : `Reserve ${PLAN_LABEL[notice.plan]}`}
            </a>
          </div>
        )}
        {time && (
          <div>
            <p className="ui-settings-lede">
              AI time in your pass:{" "}
              <span className="font-medium text-text-primary">{time.line}</span>
            </p>
            <ProgressBar
              value={time.percent}
              tone={time.percent <= 10 ? "warning" : "accent"}
              className="my-2 h-2"
            />
            <p className="ui-settings-lede">
              It stops at zero, never past it. The free models and your own keys carry on.
            </p>
          </div>
        )}
        <List aria-label="Your plan">
          <ListRow
            href={OWN_MODEL_SETTINGS_PATH}
            icon={KeyRound}
            title="Use your own key"
            secondary="A stronger model, paid to the AI company. Loki never charges for it"
            chevron
          />
          {!operator && <ListRow href="/pricing" icon={ListChecks} title="See plans" chevron />}
        </List>
      </Section>

      {!operator && (
        <Section title="Get more room">
          {/* How a plan is paid is said once, at the foot (pricingBillingNote). */}
          <p className="ui-settings-lede">
            A plan lifts the project limit and includes AI time on frontier models, in dollars, for
            chat and builds. It is capped at exactly what the plan includes.
          </p>
          {buyable.length > 0 ? (
            <List aria-label="Plans you can buy">
              {buyable.map((p) => (
                <ListRow
                  key={p.key}
                  href={payUrls[p.key]}
                  external
                  icon={Bitcoin}
                  title={`${plan === p.key && daysLeft !== null && daysLeft > 0 ? "Extend" : "Subscribe to"} ${p.name}`}
                  secondary="A month, paid in Bitcoin"
                  trailing={`${PRICING_CURRENCY} ${p.priceMonthly}`}
                />
              ))}
            </List>
          ) : priced.length > 0 ? (
            <>
              {reservedPlan && (
                <p className="ui-settings-lede">
                  You reserved {PLAN_LABEL[reservedPlan]}. Your place is kept and nothing is charged
                  until checkout opens for your account.
                </p>
              )}
              <List aria-label="Plans you can reserve">
                {priced.map((p) => (
                  <ListRow
                    key={p.key}
                    href={planCheckoutPath(p.key)}
                    icon={Bitcoin}
                    title={`${reservedPlan === p.key ? "Reserved" : "Reserve"} ${p.name}`}
                    trailing={`${PRICING_CURRENCY} ${p.priceMonthly}`}
                    chevron
                  />
                ))}
              </List>
            </>
          ) : (
            <p className="ui-settings-lede">
              Prices are not announced yet. Every plan is free until they are.
            </p>
          )}
        </Section>
      )}

      <Section title="For teams">
        <List aria-label="For teams">
          {NOT_LIVE_YET.map((row) => (
            <ListRow key={row.title} {...row} trailing="Not live yet" />
          ))}
        </List>
      </Section>

      {grants.length > 0 && (
        <Section title="Passes">
          <List aria-label="Passes">
            {grants.map((g) => (
              <ListRow
                key={g.id}
                icon={Check}
                title={PLAN_LABEL[g.plan]}
                secondary={`${g.periodDays} days · until ${formatViewerDate(g.expiresAt)}`}
                trailing={g.amountBtc ? `₿${g.amountBtc}` : "granted"}
              />
            ))}
          </List>
        </Section>
      )}

      {!operator && <p className="ui-settings-lede">{pricingBillingNote(buyable.length > 0)}</p>}
    </section>
  );
}
