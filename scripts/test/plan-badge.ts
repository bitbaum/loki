/**
 * The plan badge says the truth about a plan and always offers one way up
 * (lib/plan-badge.ts). Pure: no database, no clock but the one passed in.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PLAN_BADGE_WORDS,
  SOON_DAYS,
  planBadgeProps,
  type PlanFacts,
} from "../../src/lib/plan-badge";

const now = new Date("2026-12-17T12:00:00Z");
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
const formatDate = (iso: string) => iso.slice(0, 10);
const facts = (over: Partial<PlanFacts>): PlanFacts => ({
  plan: "free",
  planStatus: null,
  planExpiresAt: null,
  ownKey: false,
  operator: false,
  ...over,
});
const badge = (over: Partial<PlanFacts>) => planBadgeProps(facts(over), { formatDate, now });

// Free: named, with Upgrade to the plans and the sentence that says what paying changes.
const free = badge({});
assert.equal(free?.planName, "Free");
assert.equal(free?.status, "free");
assert.equal(free?.upgradeHref, "/pricing");
assert.equal(free?.detail, PLAN_BADGE_WORDS.freePitch);

// Their own key is said, and the plan is still offered.
const own = badge({ ownKey: true });
assert.equal(own?.status, "own-key");
assert.equal(own?.upgradeHref, "/pricing");

// A running pass: its name, its end, and the way to the next plan.
const pro = badge({ plan: "pro", planStatus: "active", planExpiresAt: inDays(20) });
assert.equal(pro?.planName, "Pro");
assert.equal(pro?.status, "active");
assert.equal(pro?.detail, `until ${inDays(20).slice(0, 10)}`);
assert.equal(pro?.upgradeHref, "/pricing");

// Running out: days left, and Extend goes to that plan's own page.
const soon = badge({
  plan: "personal",
  planStatus: "active",
  planExpiresAt: inDays(SOON_DAYS - 4),
});
assert.equal(soon?.status, "expires-soon");
assert.equal(soon?.detail, "3 days left");
assert.equal(soon?.upgradeLabel, "Extend");
assert.equal(soon?.upgradeHref, "/pricing/personal");

// The top plan has nothing above it: no Upgrade at all, until it runs out.
assert.equal(badge({ plan: "team", planExpiresAt: inDays(25) })?.upgradeHref, null);
assert.equal(badge({ plan: "team", planExpiresAt: inDays(2) })?.upgradeHref, "/pricing/team");

// A pass that ended is Free now, whatever the row still says before the nightly downgrade.
assert.equal(badge({ plan: "pro", planExpiresAt: inDays(-1) })?.status, "free");
// A hand-granted plan with no end is held, with no date invented.
const noEnd = badge({ plan: "pro" });
assert.equal(noEnd?.status, "active");
assert.equal(noEnd?.detail, null);
// Payment due is said.
assert.equal(
  badge({ plan: "pro", planStatus: "past_due", planExpiresAt: inDays(20) })?.detail,
  "payment is due",
);

// The operator runs this Loki: no limits, so no badge and nothing to sell.
assert.equal(badge({ operator: true }), null);

// The badge is in the shell at both widths: the top bar from md up, the account menu always.
const read = (p: string) => readFileSync(p, "utf8");
assert.match(read("src/components/shell/AppTopBar.tsx"), /<TopbarPlanBadge \/>/);
assert.match(read("src/components/shell/AccountMenu.tsx"), /<MenuPlanBadge \/>/);
assert.match(read("src/app/(app)/layout.tsx"), /planFacts=\{planFacts\}/);
// The component stays product-free so it can move to accountkit beside Heidi's.
assert.doesNotMatch(read("src/components/plan/PlanBadge.tsx"), /from "@\/|from "\.\.?\//);

console.log("plan-badge: ok");
