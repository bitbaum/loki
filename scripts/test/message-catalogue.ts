// The message catalogue and its reader (src/messages/en.json, lib/i18n/messages;
// redesign PRD 2.10, item R3.1).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ENGLISH,
  PSEUDO_LONG,
  catalogueFor,
  formatMessage,
  keysOf,
  lookup,
  parseMessage,
  pseudoLong,
  translator,
} from "../../src/lib/i18n/messages";
import { pickLanguage } from "../../src/lib/i18n/language";
import { menuLabel, navLabel } from "../../src/lib/i18n/nav";
import { NAV, PAGE_GROUPS, moreSheet } from "../../src/config/navigation";
import { visibleText } from "./lib/visible-text";

// ── Reading a message ───────────────────────────────────────────────────────
assert.equal(formatMessage("Hello {name}.", { name: "Anna" }), "Hello Anna.");
const files = "{n, plural, =0 {No files} one {# file} other {# files}}";
assert.equal(formatMessage(files, { n: 0 }), "No files");
assert.equal(formatMessage(files, { n: 1 }), "1 file");
assert.equal(
  formatMessage(files, { n: 1200 }),
  "1,200 files",
  "the count is written as the language writes numbers",
);
// The language's own plural forms: Arabic has six, and "few" is one of them.
assert.equal(formatMessage("{n, plural, one {un} few {few} other {many}}", { n: 3 }, "ar"), "few");
assert.equal(
  formatMessage("{role, select, owner {You own it} other {You are a guest}}", { role: "owner" }),
  "You own it",
);
assert.equal(
  formatMessage("{role, select, owner {You own it} other {You are a guest}}", { role: "x" }),
  "You are a guest",
);
assert.equal(
  formatMessage("{n, plural, one {{who} has # file} other {{who} has # files}}", {
    n: 2,
    who: "Anna",
  }),
  "Anna has 2 files",
);
// A message that cannot be read fails loudly, here and not at a click.
for (const bad of ["{n, plural, one {x}}", "{open", "close}", "{n, number}"])
  assert.throws(() => parseMessage(bad), undefined, bad);

// ── The English catalogue ───────────────────────────────────────────────────
const keys = keysOf(ENGLISH);
assert.ok(keys.length > 100);
for (const key of keys) {
  const message = lookup(ENGLISH, key)!;
  assert.ok(message.trim().length > 0, `${key} is not blank`);
  assert.doesNotThrow(() => parseMessage(message), `${key} can be read`);
}
// One source: the navigation's English is the catalogue's, not a second copy.
const navigation = fs.readFileSync("src/config/navigation.ts", "utf8");
assert.doesNotMatch(
  navigation,
  /^\s*(label|description|question):\s*\n?\s*"/m,
  "config/navigation reads its words from src/messages/en.json",
);
const t = translator("en");
for (const item of Object.values(NAV)) {
  assert.equal(lookup(ENGLISH, `nav.${item.id}`), item.label, `nav.${item.id}`);
  assert.equal(lookup(ENGLISH, `navDescription.${item.id}`), item.description);
  assert.equal(navLabel(t, item), item.label);
}
for (const group of PAGE_GROUPS)
  for (const tab of group.tabs) assert.ok(tab.label.trim(), `${tab.href} has a tab name`);
// Every row of the phone's More sheet has its words in the catalogue.
for (const viewer of ["owner", "member"] as const)
  for (const entry of moreSheet(viewer)) {
    assert.ok(
      lookup(ENGLISH, `menu.${entry.id}`) ?? lookup(ENGLISH, `nav.${entry.id}`),
      `the menu row "${entry.id}" is in the catalogue`,
    );
    assert.equal(menuLabel(t, entry), entry.label);
  }
// An entry the catalogue does not know keeps its own label; it is never a key or a blank.
assert.equal(navLabel(t, { id: "made-from-data", label: "Heidi" }), "Heidi");

// ── A key another language lacks reads as English ───────────────────────────
assert.equal(translator("de")("nav.goals"), "Goals");
assert.equal(translator("de")("shell.needCare", { count: 2 }), "2 need care");

// ── The long-text test language ─────────────────────────────────────────────
const long = translator(PSEUDO_LONG);
assert.equal(long("nav.goals"), "Göáls one");
assert.equal(long("shell.needCare", { count: 1 }), "1 ñééds çáré one");
assert.equal(
  long("shell.signedInOnThisPhone", { role: "Owner" }),
  "Owner · sígñéd íñ öñ thís phöñé one two",
);
assert.equal(pseudoLong("Saved."), "Sávéd one.", "the filler goes before the full stop");
for (const key of keys) {
  const english = lookup(ENGLISH, key)!;
  const stretched = lookup(catalogueFor(PSEUDO_LONG), key)!;
  // Placeholders and plural branches are left as they were.
  const shape = (m: string) =>
    JSON.stringify(parseMessage(m), (k, v) => (k === "text" ? undefined : v));
  assert.equal(shape(stretched), shape(english), `${key}: the same placeholders`);
  const letters = (s: string) => s.replace(/\{[^{}]*\}|[^\p{L}]/gu, "").length;
  if (!english.includes(", plural,") && !english.includes(", select,"))
    assert.ok(
      letters(stretched) >= letters(english) * 1.3,
      `${key}: at least 30% longer ("${stretched}")`,
    );
}
// Chosen only outside production, and never offered.
assert.equal(pickLanguage({ cookie: PSEUDO_LONG, allowPseudo: true }).code, "en-XA");
assert.equal(pickLanguage({ cookie: PSEUDO_LONG, allowPseudo: true }).dir, "ltr");
assert.equal(pickLanguage({ cookie: PSEUDO_LONG }).code, "en");

// ── A converted file holds no visible text of its own (PRD 2.10, acceptance) ─
// The files moved to the catalogue so far. The rest of the tree is counted in
// docs/walks/2026-12-redesign/R3.1/README.md; a file joins this list when its
// last string has moved.
const CATALOGUE_ONLY = [
  "src/components/public/FinalCta.tsx",
  "src/components/public/PublicFooter.tsx",
  "src/components/public/PublicHeaderActions.tsx",
  "src/components/public/PublicActions.tsx",
  "src/components/public/PublicMasthead.tsx",
  "src/components/shell/AppTopBar.tsx",
  "src/components/shell/HelpPanel.tsx",
  "src/components/shell/MobileNav.tsx",
  "src/components/shell/NotificationPanel.tsx",
  "src/components/shell/MobileNavSheet.tsx",
  "src/components/shell/sidebar/SidebarNav.tsx",
  "src/components/shell/sidebar/SidebarNavItem.tsx",
];
for (const file of CATALOGUE_ONLY) {
  const found = visibleText(file, fs.readFileSync(file, "utf8"));
  assert.deepEqual(
    found.map((f) => `${path.basename(file)}:${f.line} ${f.where} "${f.text}"`),
    [],
    `${file} takes its words from src/messages/en.json: use useT() and add the key there`,
  );
}
// The rule does see hard-coded text.
assert.deepEqual(
  visibleText(
    "x.tsx",
    '<a title="Go home" aria-label={on ? "On" : "Off"} className="text-left">{n === 1 ? "One" : `${n} many`} items</a>',
  ).map((f) => f.text),
  ["Go home", "On", "Off", "One", "many", "items"],
);
// Every key a component asks for by name exists (a typed key already cannot
// compile otherwise; this also covers a file the typecheck does not read).
const walk = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );
let asked = 0;
for (const file of walk("src")) {
  const source = fs.readFileSync(file, "utf8");
  if (!source.includes("useT(") && !source.includes("getT(")) continue;
  for (const m of source.matchAll(/\bt\(\s*"([\w.-]+)"/g)) {
    asked++;
    assert.ok(
      lookup(ENGLISH, m[1]!) !== null,
      `${file} asks for "${m[1]}", which src/messages/en.json lacks`,
    );
  }
}
assert.ok(asked > 15);
// One read of the request's language: the root layout (lang, dir) and a
// server component's words ask the same function, so they cannot disagree.
const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
assert.match(layout, /const language = await requestLanguage\(\);/);
assert.doesNotMatch(
  layout,
  /LANGUAGE_COOKIE|accept-language/,
  "the layout does not read the cookie itself",
);
const server = fs.readFileSync("src/lib/i18n/server.ts", "utf8");
assert.match(
  server,
  /allowPseudo: process\.env\.NODE_ENV !== "production"/,
  "no test language in production",
);
assert.match(server, /translator\(\(await requestLanguage\(\)\)\.code\)/);
console.log(`message-catalogue: ok (${keys.length} keys, ${asked} asked for by name)`);
