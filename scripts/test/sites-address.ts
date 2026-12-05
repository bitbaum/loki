// A data site may never take an address an app already answers on.
//
// The reserved set is derived from apps.conf, so the load-bearing test is the
// one against the REAL register: every host in it must resolve `reserved`.
// Adding an app then reserves its name in the same commit, and a site row can
// never shadow it. The fixture tests pin the rule itself, including that it
// actually moves when the register does (a check that cannot fail proves
// nothing).
//
// Run: npx tsx scripts/test/sites-address.ts
import { readAppsConf, parseAppsConf } from "@/lib/register/apps-conf";
import {
  HOSTS_OUTSIDE_THE_REGISTER,
  checkSiteSlug,
  labelUnder,
  normaliseHost,
  reservedSiteLabels,
  resolveHost,
} from "@/lib/sites/address";
import { RESERVED_SITE_SLUGS } from "@/lib/site-slug";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

const BASE = "orangecat.ch";

// ------------------------------------------------------ the real register
{
  const apps = readAppsConf();
  ok(apps.length > 10, `apps.conf is read (${apps.length} rows)`);
  let hosts = 0;
  for (const app of apps) {
    for (const d of app.domains) {
      const r = resolveHost(d, apps, BASE);
      if (labelUnder(d, BASE) !== null) {
        hosts++;
        ok(r.kind === "reserved", `apps.conf host ${d} (${app.name}) is reserved, got ${r.kind}`);
      } else {
        // An own domain (sinktattoo.com) is not a free address at all.
        ok(r.kind !== "site", `own domain ${d} is never a free site address`);
      }
      const label = labelUnder(d, BASE);
      if (label) ok(!checkSiteSlug(label, apps, BASE).ok, `a new site cannot take "${label}"`);
    }
    ok(
      !checkSiteSlug(app.name, apps, BASE).ok,
      `a new site cannot take the row name "${app.name}"`,
    );
  }
  ok(hosts > 20, `checked every free host in apps.conf (${hosts})`);

  for (const label of ["heidi", "solon", "causius", "diplodoctor", "kivvi", "camille"]) {
    ok(resolveHost(`${label}.${BASE}`, apps, BASE).kind === "reserved", `${label} is reserved`);
  }
  for (const label of HOSTS_OUTSIDE_THE_REGISTER) {
    ok(
      resolveHost(`${label}.${BASE}`, apps, BASE).kind === "reserved",
      `${label} (outside the register) is reserved`,
    );
  }
  for (const label of RESERVED_SITE_SLUGS) {
    ok(!checkSiteSlug(label, apps, BASE).ok, `infrastructure label ${label} is refused`);
  }
  // A name nobody holds is a site address.
  const free = resolveHost("baeckerei-muster.orangecat.ch", apps, BASE);
  ok(free.kind === "site" && free.slug === "baeckerei-muster", "an unheld name resolves to a site");
}

// ------------------------------------------------ the rule moves with the register
{
  const before = parseAppsConf("");
  ok(
    resolveHost("newapp.orangecat.ch", before, BASE).kind === "site",
    "unregistered name is a site address",
  );
  const after = parseAppsConf(
    "newapp|4999|newapp.orangecat.ch,alias.orangecat.ch,newapp.com|/x|.|-|bitbaum|product|live|-|-|-",
  );
  ok(
    resolveHost("newapp.orangecat.ch", after, BASE).kind === "reserved",
    "adding a row reserves its host",
  );
  ok(
    resolveHost("alias.orangecat.ch", after, BASE).kind === "reserved",
    "every host of the row is reserved",
  );
  ok(!checkSiteSlug("newapp", after, BASE).ok, "checkSiteSlug refuses the newly registered name");
  ok(reservedSiteLabels(after, BASE).has("newapp"), "the row name itself is reserved");
  ok(!reservedSiteLabels(after, BASE).has("newapp.com"), "an own domain adds no free label");
}

// ------------------------------------------------------- host normalisation
{
  ok(
    normaliseHost("Camille.OrangeCat.CH:443") === "camille.orangecat.ch",
    "case and port are dropped",
  );
  ok(normaliseHost("x.orangecat.ch.") === "x.orangecat.ch", "a trailing dot is dropped");
  ok(resolveHost("orangecat.ch", [], BASE).kind === "reserved", "the apex is never a site");
  ok(resolveHost("www.orangecat.ch", [], BASE).kind === "reserved", "www is never a site");
  ok(
    resolveHost("a.b.orangecat.ch", [], BASE).kind === "not-ours",
    "two labels deep is not ours (the wildcard covers one)",
  );
  ok(
    resolveHost("x.hirnli.orangecat.ch", [], BASE).kind === "not-ours",
    "hirnli tenants are hirnli's",
  );
  ok(
    resolveHost("evil-orangecat.ch", [], BASE).kind === "not-ours",
    "a lookalike domain is not ours",
  );
  ok(
    resolveHost("orangecat.ch.evil.com", [], BASE).kind === "not-ours",
    "a suffix trick is not ours",
  );
  ok(
    resolveHost("camille.ch", [], BASE).kind === "not-ours",
    "an own domain is a site_domains lookup, not this",
  );
  ok(
    resolveHost("-bad.orangecat.ch", [], BASE).kind === "not-ours",
    "a malformed label is not a site",
  );
  ok(resolveHost("[::1]:443", [], BASE).kind === "not-ours", "an IPv6 literal is not a site");
  const r = resolveHost("Shop.orangecat.ch:8443", [], BASE);
  ok(r.kind === "site" && r.slug === "shop", "a normalised host resolves to its slug");
}

// ------------------------------------------------------------ slug grammar
{
  ok(checkSiteSlug("  baeckerei  ", [], BASE).ok, "surrounding space is trimmed");
  for (const bad of ["", "-a", "a-", "A", "a_b", "a.b", "x".repeat(64)]) {
    ok(!checkSiteSlug(bad, [], BASE).ok, `"${bad.slice(0, 12)}" is refused`);
  }
  ok(checkSiteSlug("x".repeat(63), [], BASE).ok, "63 characters (the DNS label limit) is allowed");
}

console.log(`sites-address: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
