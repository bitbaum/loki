#!/usr/bin/env node
/**
 * Screenshots of the public chrome on the REAL app (built and started, not
 * a stage), for a parity ledger: a move of the header, menu or footer onto a
 * shared package may make nothing worse, and these pictures are the
 * evidence (.github/workflows/chrome-ledger.yml runs it on demand only).
 *
 *   BASE=http://127.0.0.1:3000 OUT=ledger node scripts/ledger/public-chrome-shots.mjs /share/task/x
 *
 * For every page, width and theme: the header with the menu closed, the menu
 * open (where the width has one), and the footer. It also writes facts the
 * pictures cannot show (focus staying in the open menu, the main action's
 * fill, the bar's blur) to OUT/facts.json.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://127.0.0.1:3000";
const OUT = process.env.OUT ?? "ledger";
const pages = ["/", "/pricing", ...process.argv.slice(2)];
const widths = [360, 390, 834, 1280, 1440];
fs.mkdirSync(OUT, { recursive: true });

// Every page of the app, signed in and out, at 390 and 1920 px, beside the
// chrome's own pictures (OUT/pages). It starts the same build once more on a
// port of its own, so the two never share a session.
const everyPage = spawnSync("npx", ["tsx", "scripts/shots/page-shots.ts"], {
  stdio: "inherit",
  env: { ...process.env, OUT: path.join(OUT, "pages"), START_APP: "3100" },
});
if (everyPage.status !== 0) process.exitCode = 1;
// Named pages only: the chrome's own pictures were not asked for.
if (process.env.ROUTES) process.exit();

const facts = {};

const browser = await chromium.launch();
for (const scheme of ["light", "dark"]) {
  for (const width of widths) {
    for (const route of pages) {
      const name = `${route === "/" ? "home" : route.split("/").filter(Boolean)[0]}-${width}-${scheme}`;
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        colorScheme: scheme,
        isMobile: width < 768,
        hasTouch: width < 768,
      });
      // next-themes reads its choice from storage; set it so "dark" is dark.
      await context.addInitScript((s) => {
        try {
          localStorage.setItem("loki-theme", s);
        } catch {}
      }, scheme);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
      await page.goto(BASE + route, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      const f = (facts[name] = { errors });
      f.header = await page.evaluate(() => {
        const h = document.querySelector("header");
        const cs = h ? getComputedStyle(h) : null;
        const before = h ? getComputedStyle(h, "::before") : null;
        return {
          height: h?.getBoundingClientRect().height,
          bg: cs?.backgroundColor,
          blur: before?.backdropFilter || cs?.backdropFilter,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      await page.screenshot({ path: path.join(OUT, `${name}-closed.png`) });
      const button = page.locator(".sk-grouped-menu > summary");
      if (await button.isVisible().catch(() => false)) {
        await button.click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(OUT, `${name}-open.png`) });
        let escaped = 0;
        for (let i = 0; i < 45; i++) {
          await page.keyboard.press("Tab");
          if (
            !(await page.evaluate(() =>
              Boolean(document.activeElement?.closest(".sk-grouped-menu")),
            ))
          )
            escaped++;
        }
        f.menu = {
          tabEscapes: escaped,
          buttonOpen: await button.innerText(),
          mainFill: await page
            .locator(".sk-grouped-actions a.ui-public-cta")
            .first()
            .evaluate((el) => getComputedStyle(el).backgroundColor)
            .catch(() => null),
          appearance: await page
            .locator(".sk-grouped-actions .ui-public-actions-appearance")
            .innerText()
            .catch(() => null),
          report: await page
            .locator(".sk-grouped-panel a[data-loki-report]")
            .getAttribute("href")
            .catch(() => null),
        };
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
      const footer = page.locator("footer").last();
      await footer.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await footer.screenshot({ path: path.join(OUT, `${name}-footer.png`) });
      f.footer = await footer.evaluate((el) => {
        const links = [...el.querySelectorAll("nav a")];
        const tops = links.slice(0, 4).map((a) => a.getBoundingClientRect().top);
        return {
          pitch: tops.length > 1 ? tops[1] - tops[0] : null,
          fontSize: links[0] ? getComputedStyle(links[0]).fontSize : null,
          brandMark: Boolean(el.querySelector(".sk-footer-brand svg")),
          report: el.querySelector("a[data-loki-report]")?.getAttribute("href") ?? null,
        };
      });
      await context.close();
    }
  }
}
await browser.close();
fs.writeFileSync(path.join(OUT, "facts.json"), JSON.stringify(facts, null, 2));
console.log(`public-chrome-shots: ${Object.keys(facts).length} views into ${OUT}`);
