// The public site's places, once (config/public-chrome; redesign PRD 4.1,
// 4.3 points 5 and 8): the header, the footer and the phone menu read one
// list, so a place cannot be on a computer and missing on a phone.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  PUBLIC_ELSEWHERE,
  PUBLIC_GROUPS,
  PUBLIC_HEADER,
  publicChromeLinks,
  publicChromePaths,
} from "../../src/config/public-chrome";
import { publicPagePaths } from "../../src/lib/public-pages";
import { ENGLISH, lookup } from "../../src/lib/i18n/messages";
import { visibleText } from "./lib/visible-text";

// The header's five places, in the sheet's order.
assert.deepEqual(
  PUBLIC_HEADER.map((l) => [l.label, l.href]),
  [
    ["Why Loki", "/why"],
    ["Pricing", "/pricing"],
    ["Docs", "/docs"],
    ["Thoughts", "/thoughts"],
    ["Download", "/download"],
  ],
);
// The three groups of the footer and the phone menu (sheets v5-public-footer-desktop, v5-public-menu-v2-phone).
assert.deepEqual(
  PUBLIC_GROUPS.map((g) => [g.heading, g.links.map((l) => l.label)]),
  [
    [
      "Product",
      [
        "How it works",
        "Compare",
        "No screen",
        "Roadmap",
        "Whitepaper",
        "Fleet",
        "Changelog",
        "Releases",
      ],
    ],
    ["Start", ["Build something", "Raise it first", "Change a website", "Make it yours"]],
    ["Company", ["Investors", "Support", "Report a problem", "License", "Privacy", "Terms"]],
  ],
);
// "Report a problem" is beside Support, and works as a plain link too.
const company = PUBLIC_GROUPS.find((g) => g.id === "company")!.links;
assert.equal(company[company.findIndex((l) => l.id === "support") + 1]!.id, "report");
assert.equal(company.find((l) => l.report)!.href, "/support");

// Every link once; every word from the catalogue; every page exists.
const links = publicChromeLinks();
assert.equal(new Set(links.map((l) => l.id)).size, links.length, "no place is listed twice");
for (const link of links) {
  assert.equal(lookup(ENGLISH, `publicNav.${link.id}`), link.label, `publicNav.${link.id}`);
  if (link.external) assert.match(link.href, /^https:\/\//, `${link.id} is another site`);
  else {
    const page = `src/app${link.href}/page.tsx`;
    assert.ok(
      fs.existsSync(page) || fs.existsSync(page.replace("src/app/", "src/app/(public)/")),
      `${link.href} is a page of this site (${page})`,
    );
  }
}
// Nothing here leads into GitHub: the organisation is hidden from visitors.
assert.ok(links.every((l) => !l.href.includes("github.com")));
assert.equal(PUBLIC_ELSEWHERE.length, 3);
// The sitemap knows every place the chrome links.
for (const href of publicChromePaths())
  assert.ok(publicPagePaths().includes(href), `the sitemap lists ${href}`);

// ── One list: the chrome reads it and keeps none of its own ─────────────────
// The header, the phone menu and the footer are @bitbaum/sitekit's; Loki's
// files only hand it this list, translated (fleet SHARED.md: the header,
// menu and footer belong to sitekit).
const read = (file: string) => fs.readFileSync(file, "utf8");
const nav = read("src/components/public/PublicMasthead.tsx");
const footer = read("src/components/public/PublicFooter.tsx");
for (const [file, source] of [
  ["PublicMasthead.tsx", nav],
  ["PublicFooter.tsx", footer],
] as const) {
  assert.match(source, /from "@\/config\/public-chrome"/, `${file} reads the one list`);
  assert.match(source, /from "@bitbaum\/sitekit\/react"/, `${file} is drawn by sitekit`);
  assert.doesNotMatch(source, /href:\s*"\//, `${file} keeps no list of its own`);
  // And no words of its own: they are in the catalogue (R3.1).
  assert.deepEqual(
    visibleText(file, source).map((f) => `${path.basename(file)}:${f.line} "${f.text}"`),
    [],
    `${file} takes its words from src/messages/en.json`,
  );
}
assert.match(nav, /<SiteMasthead[\s\S]*appearance="application"[\s\S]*menuStyle="links"/);
assert.match(footer, /<SiteFooter[\s\S]*appearance="application"/);
// The phone menu draws the header's places and every group; the footer draws every group.
assert.match(nav, /PUBLIC_HEADER\.map[\s\S]*PUBLIC_GROUPS\.map[\s\S]*PUBLIC_ELSEWHERE\.map/);
assert.match(footer, /PUBLIC_GROUPS\.map[\s\S]*PUBLIC_ELSEWHERE\.map/);
// The hand-made header and menu are gone, so nothing draws a second one.
assert.ok(!fs.existsSync("src/components/public/PublicNav.tsx"), "no local PublicNav");
// The old list is gone, so nothing can read it by mistake.
assert.doesNotMatch(read("src/config/auth.ts"), /PUBLIC_NAV/);
console.log(`public-chrome: ok (${links.length} links, ${publicChromePaths().length} pages)`);
