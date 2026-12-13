// The interface language (lib/i18n/language; redesign PRD 2.10, item R3.1):
// the person's choice, then the browser's list, then English; never a
// language without a catalogue. Pure.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  FOLLOW_BROWSER,
  LANGUAGES,
  PSEUDO_RTL,
  acceptedLanguages,
  offeredLanguages,
  pickLanguage,
  type Language,
} from "../../src/lib/i18n/language";

// ── Today: English is the only language with a catalogue ────────────────────
assert.deepEqual(
  offeredLanguages().map((l) => l.code),
  ["en"],
);
// So a German browser, a German cookie and a German account all get English,
// not a page of keys.
assert.deepEqual(pickLanguage({ account: "de", cookie: "de", acceptLanguage: "de-CH,de;q=0.9" }), {
  code: "en",
  dir: "ltr",
  from: "default",
});
assert.equal(pickLanguage({}).code, "en");
// Each language is listed in its own name, and Arabic runs right to left.
assert.equal(LANGUAGES.find((l) => l.code === "ja")?.name, "日本語");
assert.equal(LANGUAGES.find((l) => l.code === "ar")?.dir, "rtl");
assert.equal(LANGUAGES.filter((l) => l.dir === "rtl").length, 1);

// ── The browser's list ──────────────────────────────────────────────────────
assert.deepEqual(acceptedLanguages("de-CH,de;q=0.9,en;q=0.8,*;q=0.1"), ["de-CH", "de", "en"]);
assert.deepEqual(acceptedLanguages("en;q=0.5, fr;q=0.9, it;q=0"), ["fr", "en"]);
assert.deepEqual(acceptedLanguages(null), []);

// ── When more languages have catalogues (as a test only) ────────────────────
const all: Language[] = LANGUAGES.map((l) => ({ ...l, available: true }));
const pick = (input: Parameters<typeof pickLanguage>[0]) =>
  pickLanguage({ ...input, languages: all });
// The account's choice wins over this browser's cookie, which wins over the browser's list.
assert.deepEqual(pick({ account: "fr", cookie: "de", acceptLanguage: "it" }), {
  code: "fr",
  dir: "ltr",
  from: "account",
});
assert.deepEqual(pick({ cookie: "de", acceptLanguage: "it" }), {
  code: "de",
  dir: "ltr",
  from: "cookie",
});
assert.deepEqual(pick({ acceptLanguage: "it-CH,it;q=0.9" }), {
  code: "it",
  dir: "ltr",
  from: "browser",
});
// "Follow browser" undoes a choice.
assert.equal(
  pick({ account: FOLLOW_BROWSER, cookie: FOLLOW_BROWSER, acceptLanguage: "ja" }).code,
  "ja",
);
// A region falls back to its language; Chinese of the mainland is Simplified;
// Traditional has no catalogue and is not passed off as Simplified.
assert.equal(pick({ acceptLanguage: "de-CH" }).code, "de");
assert.equal(pick({ acceptLanguage: "zh-CN" }).code, "zh-Hans");
assert.equal(pick({ acceptLanguage: "zh-TW,en;q=0.5" }).code, "en");
// Arabic mirrors the page.
assert.deepEqual(pick({ acceptLanguage: "ar-EG" }), { code: "ar", dir: "rtl", from: "browser" });
// A choice that is not a language Loki has is ignored, not shown as a blank page.
assert.equal(pick({ cookie: "tlh", acceptLanguage: "ko" }).code, "ko");
assert.equal(pick({ cookie: "<script>" }).code, "en");

// ── The walk's mirrored test language: never in production ──────────────────
assert.equal(pickLanguage({ cookie: PSEUDO_RTL }).code, "en");
assert.deepEqual(pickLanguage({ cookie: PSEUDO_RTL, allowPseudo: true }), {
  code: PSEUDO_RTL,
  dir: "rtl",
  from: "cookie",
});

// ── The page says its language and direction ────────────────────────────────
const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
assert.match(layout, /lang=\{language\.code\}/);
assert.match(layout, /dir=\{language\.dir\}/);
assert.doesNotMatch(layout, /lang="en"/, "the language is not hard-coded on <html>");
console.log("language-choice: ok");
