// Idea, funded, built — the road for someone with no budget — is one config
// (config/fund-path.ts). Pinned here: the three steps, in order, each on the
// product where it happens and each pointing at a real address; the page is
// public and linked from /build and the footer; and the words promise only
// what the two products do (docs/architecture/orangecat-fund-to-build.md):
// money never starts work, support is Bitcoin, neither product needs the other.
// Run: npx tsx scripts/test/fund-path.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FUND_FACTS, FUND_LINE, FUND_PAGE, FUND_STEPS } from "@/config/fund-path";
import { ECOSYSTEM } from "@/config/ecosystem";
import { PUBLIC_GROUPS } from "@/config/public-chrome";

// ---- the three steps ----
assert.deepEqual(
  FUND_STEPS.map((s) => s.id),
  ["out", "funded", "built"],
  "out, funded, built: the order a person lives it",
);
assert.deepEqual(
  FUND_STEPS.map((s) => s.where),
  [ECOSYSTEM.orangeCat.title, ECOSYSTEM.orangeCat.title, ECOSYSTEM.loki.title],
  "money is OrangeCat's, work is Loki's",
);
const oc = new URL(ECOSYSTEM.orangeCat.siteUrl).origin;
for (const s of FUND_STEPS) {
  for (const field of ["title", "body", "cta"] as const)
    assert.ok(s[field].trim(), `${s.id}.${field}`);
  assert.ok(!/\bsats?\b|crypto/i.test(s.body), "house words");
  if (s.where === ECOSYSTEM.orangeCat.title)
    assert.ok(s.href.startsWith(`${oc}/`), `${s.id} leads to OrangeCat, from the one origin`);
  else assert.ok(s.href.startsWith("/"), `${s.id} stays on Loki`);
}

// ---- the page, and the ways to it ----
assert.equal(FUND_PAGE.path, "/fund");
assert.equal(FUND_LINE.href, FUND_PAGE.path);
const proxy = readFileSync("src/proxy.ts", "utf8");
assert.match(proxy, /\|fund\(\?:\/\|\$\)\|/, "/fund is public");
const build = readFileSync("src/app/build/page.tsx", "utf8");
assert.match(build, /href=\{FUND_LINE\.href\}/, "the page of doors names the way with no budget");
assert.ok(
  PUBLIC_GROUPS.some((g) => g.links.some((l) => l.href === FUND_PAGE.path)),
  "and the footer lists it",
);
const page = readFileSync("src/app/fund/page.tsx", "utf8");
assert.match(page, /FUND_STEPS\.map/, "the page draws the config's steps, not its own");
assert.equal((page.match(/className="ui-public-cta["\s]/g) ?? []).length, 1, "one orange action");

// ---- only what is true ----
const facts = FUND_FACTS.map((f) => `${f.title} ${f.body}`).join("\n");
assert.match(facts, /never starts an agent/, "funding never dispatches");
assert.match(facts, /Bitcoin/, "support is Bitcoin today, and the page says so");
assert.match(facts, /without an\s+OrangeCat account/, "Loki needs no OrangeCat account");
const all = `${FUND_PAGE.lede}\n${FUND_STEPS.map((s) => s.body).join("\n")}\n${facts}`;
assert.ok(!/guarantee|will be funded|investors? will/i.test(all), "no promise of money");
assert.ok(!/—/.test(all), "plain sentences");

console.log("fund-path: ok");
