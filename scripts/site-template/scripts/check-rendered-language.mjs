/** Run after starting the built app. List public paths in LANGUAGE_ROUTES. */
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { defaultLocale, locales } from "../i18n/routing.ts";

const shared = process.env.LANGKIT_RENDERED_SOURCE;
const { collectRenderedText, findRenderedLanguageLeaks } = await import(
  shared ? pathToFileURL(shared).href : "@bitbaum/langkit/rendered"
);
const base = process.env.BASE ?? "http://127.0.0.1:3000";
const paths = (process.env.LANGUAGE_ROUTES ?? "/").split(",");
const exceptions = Object.fromEntries(
  locales.map((lang) => [
    `language-name-${lang}`,
    { lang, reason: "The language picker spells each language in its own language." },
  ]),
);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const path of paths) {
    const snapshots = [];
    for (const locale of locales) {
      const route = `/${locale}${path === "/" ? "" : path}`;
      const response = await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded" });
      if (!response?.ok())
        throw new Error(`${route} returned ${response?.status() ?? "no response"}`);
      await page.locator("main").waitFor();
      snapshots.push({ locale, route, fragments: await page.evaluate(collectRenderedText) });
    }
    for (const { locale, route, fragments } of snapshots) {
      const findings = findRenderedLanguageLeaks(fragments, {
        locale,
        exceptions,
        sources: snapshots.filter((snapshot) => snapshot.locale === defaultLocale),
      });
      if (findings.length) process.exitCode = 1;
      process.stdout.write(`${route}: ${findings.length} language finding(s)\n`);
      for (const { kind, text } of findings.slice(0, 10)) {
        process.stdout.write(`  ${kind}: ${text.slice(0, 160)}\n`);
      }
    }
  }
} finally {
  await browser.close();
}
