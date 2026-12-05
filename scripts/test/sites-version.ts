// What may be stored as a site version, and which sitekit it was checked by.
//
// Two lines held here:
//   1. Only a spec sitekit accepts is storable, and a refusal names the field
//      (a generator retries on exactly that path).
//   2. SITEKIT_VERSION, which every version row records, is the version that
//      is actually installed AND the exact pin in package.json. A sitekit
//      upgrade that forgets the constant would stamp new rows with a schema
//      they were not checked against.
//
// Run: npx tsx scripts/test/sites-version.ts
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { SITEKIT_VERSION, checkSiteSpec } from "@/lib/sites/version";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

const valid = {
  chrome: { name: "Bäckerei Muster", tagline: "Brot seit 1950", footerNote: "Ein Beispiel." },
  pages: [
    {
      path: "",
      title: "Willkommen",
      sections: [
        {
          kind: "hero",
          statement: "Frisches Brot",
          lead: ["Jeden Morgen ab sechs."],
          actions: [{ label: "Kontakt", href: "#kontakt" }],
        },
        { kind: "prose", paragraphs: ["Jeden Morgen ab sechs."] },
        {
          kind: "contact",
          anchor: "kontakt",
          locations: [{ name: "Laden", address: "Musterstrasse 1, 8000 Zürich" }],
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------- accepted
{
  const r = checkSiteSpec(valid);
  ok(r.ok, `a well-formed spec is accepted${r.ok ? "" : `: ${JSON.stringify(r.issues)}`}`);
}

// ---------------------------------------------------------------- refused, with the path
{
  const r = checkSiteSpec({ ...valid, pages: [] });
  ok(
    !r.ok && r.issues.some((i) => i.path === "pages"),
    "a site with no pages is refused at `pages`",
  );
}
{
  const bad = structuredClone(valid);
  (bad.pages[0].sections as unknown[]).push({ kind: "carousel", slides: [] });
  const r = checkSiteSpec(bad);
  ok(
    !r.ok && r.issues.some((i) => i.path.startsWith("pages.0.sections.3")),
    "an unknown section kind is refused at its own index",
  );
}
{
  const bad = structuredClone(valid);
  bad.pages[0].sections[0] = {
    kind: "hero",
    statement: "x",
    lead: [],
    actions: [{ label: "x", href: "#nowhere" }],
  };
  const r = checkSiteSpec(bad);
  ok(
    !r.ok && r.issues.some((i) => i.path.endsWith("actions.0.href")),
    "a link to an anchor nothing carries is refused at that href",
  );
}
{
  const bad = structuredClone(valid);
  bad.pages.push(structuredClone(valid.pages[0]));
  const r = checkSiteSpec(bad);
  ok(!r.ok && r.issues.some((i) => i.path === "pages.1.path"), "a duplicate page path is refused");
}
for (const junk of [null, undefined, "site", 42, []]) {
  ok(!checkSiteSpec(junk).ok, `${JSON.stringify(junk) ?? "undefined"} is refused`);
}

// ------------------------------------------------------- the version stamp
{
  const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
  const pin: string | undefined = pkg.dependencies?.["@bitbaum/sitekit"];
  ok(
    pin === SITEKIT_VERSION,
    `package.json pins @bitbaum/sitekit exactly to ${SITEKIT_VERSION} (found ${pin})`,
  );

  const require = createRequire(join(process.cwd(), "package.json"));
  const entry = require.resolve("@bitbaum/sitekit");
  const installed = JSON.parse(readFileSync(join(dirname(entry), "..", "package.json"), "utf8"));
  ok(installed.name === "@bitbaum/sitekit", "found sitekit's own package.json");
  ok(
    installed.version === SITEKIT_VERSION,
    `installed sitekit (${installed.version}) is the one versions are stamped with (${SITEKIT_VERSION})`,
  );
}

console.log(`sites-version: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
