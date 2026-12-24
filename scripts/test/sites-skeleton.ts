// Version 1 of a new data site claims nothing it does not know, and is valid.
// Run: npx tsx scripts/test/sites-skeleton.ts
import { checkSiteSpec } from "@/lib/sites/version";
import { plainSiteFromWords } from "@/lib/sites/generate";
import { applyContact } from "@/lib/sites/contact";
import { isUnwritten, skeletonSpec } from "@/lib/sites/skeleton";
import { DATA_SITE_KINDS, dataSitesEnabled, isDataSiteKind, previewUrl } from "@/lib/sites/kinds";

let pass = 0;
let fail = 0;
const ok = (c: boolean, l: string) => (c ? pass++ : (fail++, console.error(`✗ ${l}`)));

const s = skeletonSpec("Bäckerei Muster");
ok(checkSiteSpec(s).ok, "the skeleton is a valid SiteSpec");
ok(s.chrome.name === "Bäckerei Muster", "it carries the given name");
const text = JSON.stringify(s);
ok(!/\d{4}|CHF|Uhr|@|\+41/.test(text), "no invented address, hours, prices or contacts");
ok(isUnwritten(s), "it is not something to put online");
ok(isUnwritten(applyContact(s, { phone: "044 000 00 00" }, "de")), "nor with a phone number on it");
ok(!isUnwritten(plainSiteFromWords("Muster", "Brot und Kuchen.")), "their own words are");
ok(checkSiteSpec(skeletonSpec("   ")).ok, "an empty title still makes a valid site");
ok(isDataSiteKind("client-site") && isDataSiteKind("demo"), "client sites and demos are rows");
for (const k of ["client-app", "product", "infra", "library"] as const) {
  ok(!isDataSiteKind(k), `${k} keeps the repository path`);
}
ok(DATA_SITE_KINDS.length === 2, "exactly two data kinds");
ok(previewUrl("abc") === "https://sites.orangecat.ch/abc", "preview url on the preview host");
ok(!dataSitesEnabled({}), "rows are off until LOKI_DATA_SITES=1 (engine live first)");
ok(!dataSitesEnabled({ LOKI_DATA_SITES: "true" }), "only the exact value 1 turns rows on");
ok(dataSitesEnabled({ LOKI_DATA_SITES: " 1 " }), "LOKI_DATA_SITES=1 turns rows on");

console.log(`sites-skeleton: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
