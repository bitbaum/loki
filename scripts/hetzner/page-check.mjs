// Look at a live page the way a visitor on a phone does, and write down what
// was there. The deploy workflow runs it before and after shipping, and
// page-check-compare.mjs decides whether the change made the page worse.
//
// Usage: node page-check.mjs <url> <out.json> [screenshot.png]
// CHROME_PATH points at an installed Chrome (GitHub's runners ship one), so no
// browser is downloaded. Always writes <out.json>; a page that could not be
// opened is recorded as { ok: false }, never as a crash.
import fs from "node:fs";
import { chromium } from "playwright";
import { isOutsideImage } from "./page-check-compare.mjs";

const [url, out, shot] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: node page-check.mjs <url> <out.json> [screenshot.png]");
  process.exit(1);
}

const result = {
  url,
  ok: false,
  status: null,
  overflowX: false,
  errors: 0,
  // What the first few errors said, and where: a count alone left a heidi
  // rollback (2026-12-16, "0 → 1") with nothing to read and nothing to fix.
  errorTexts: [],
  // The page's OWN broken images; other sites' (and proxies of them) apart.
  brokenImages: 0,
  brokenImageSrcs: [],
  outsideBrokenImages: 0,
  textLength: 0,
  headings: 0,
  // The response came from an access-code page (X-Access-Gate), not the site.
  gated: false,
};

// One deadline for the whole look. Each Playwright call has its own timeout,
// but not all of them: on a host that accepts the connection and never answers
// (farmaciadelparco.orangecat.ch before its first deploy, 2026-10-07), `goto`
// gave up after 45s and the NEXT call waited on the still-pending navigation
// forever — holding the deploy until the job's 45-minute limit cancelled it,
// twice. Past the deadline the page is recorded as not loaded, like any other.
const DEADLINE_MS = 90_000;

/** How many error texts the reading keeps; the count stays exact. */
const MAX_ERROR_TEXTS = 5;
const deadline = setTimeout(() => {
  console.error(`page-check: gave up on ${url} after ${DEADLINE_MS / 1000}s`);
  finish();
  process.exit(0);
}, DEADLINE_MS);

let finished = false;
function finish() {
  if (finished) return;
  finished = true;
  fs.writeFileSync(out, JSON.stringify(result, null, 2));
  console.log(
    `page-check ${url}: ${result.ok ? `HTTP ${result.status}` : "did not load"}, ` +
      `sideways scroll ${result.overflowX ? "yes" : "no"}, ${result.errors} error(s), ` +
      `${result.brokenImages} broken image(s), ${result.textLength} chars, ${result.headings} heading(s)`,
  );
}

let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  let errors = 0;
  const texts = result.errorTexts;
  const note = (text) => {
    if (texts.length < MAX_ERROR_TEXTS) texts.push(text.replace(/\s+/g, " ").slice(0, 240));
  };
  page.on("pageerror", (e) => {
    errors++;
    note(`uncaught: ${e instanceof Error ? e.message : e}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    errors++;
    // "Failed to load resource" names no URL in its text; the location does.
    const where = m.location()?.url;
    note(where && !m.text().includes(where) ? `${m.text()} (${where})` : m.text());
  });
  // Loaded and quiet are two questions. A page that keeps a connection open
  // never goes quiet; asking goto for both recorded it as "did not load" with
  // its text on screen (heidi, 2026-12-14), and would have rolled it back.
  const response = await page.goto(url, { waitUntil: "load", timeout: 45_000 }).catch(() => null);
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  result.status = response?.status() ?? null;
  result.gated = Boolean(response?.headers()["x-access-gate"]);
  // Let late scripts and images settle; errors they raise belong to the page.
  await page.waitForTimeout(1500);
  const seen = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    broken: [...document.images]
      .filter((img) => img.getAttribute("src") && img.complete && img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.src),
    textLength: (document.body?.innerText ?? "").trim().length,
    headings: document.querySelectorAll("h1, h2, h3").length,
  }));
  const { broken, ...rest } = seen;
  const own = broken.filter((src) => !isOutsideImage(src, page.url()));
  Object.assign(result, rest, {
    brokenImages: own.length,
    brokenImageSrcs: own.slice(0, 5),
    outsideBrokenImages: broken.length - own.length,
    errors,
    ok: result.status !== null && result.status < 400,
  });
  if (shot) await page.screenshot({ path: shot, fullPage: true }).catch(() => undefined);
} catch (err) {
  console.error(
    `page-check: could not look at ${url}: ${err instanceof Error ? err.message : err}`,
  );
} finally {
  await browser?.close().catch(() => undefined);
}

clearTimeout(deadline);
finish();
