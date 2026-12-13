/**
 * The measured baseline of the redesign (PRD section 5 items 13 and 15, item
 * R22), for the pages that can be measured without signing in: the live
 * public pages. It reads; it changes nothing.
 *
 *   npx tsx scripts/prd-baseline.ts https://loki.orangecat.ch > docs/walks/2026-12-redesign/R22/public-<date>.md
 *
 * Per page, on a phone profile (390×844, a mid-range phone's CPU at 4×
 * slowdown, a 4G profile): largest contentful paint, layout shift, the
 * JavaScript sent (compressed bytes on the wire), and an automated
 * accessibility scan (axe-core, WCAG 2.2 A and AA). Three loads each; the
 * median is reported. Then the health endpoint, 20 calls, p50 and p95.
 *
 * INP needs a person's interaction and is not measured here.
 */
import fs from "node:fs";
import { chromium } from "playwright";

const base = (process.argv[2] ?? "").replace(/\/$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("Usage: npx tsx scripts/prd-baseline.ts https://the-site");
  process.exit(2);
}
const PAGES = [
  "/",
  "/pricing",
  "/why",
  "/how-it-works",
  "/docs",
  "/thoughts",
  "/download",
  "/sign-in",
];
const RUNS = 3;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const pct = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)]!;

async function main() {
  const axe = fs.readFileSync("node_modules/axe-core/axe.min.js", "utf8");
  const browser = await chromium.launch({
    args: ["--no-sandbox"],
    ...(process.env.STAGE_CHROME ? { executablePath: process.env.STAGE_CHROME } : {}),
  });
  const rows: string[] = [];
  const findings: string[] = [];
  for (const path of PAGES) {
    const lcp: number[] = [];
    const cls: number[] = [];
    const js: number[] = [];
    let status = 0;
    let violations: { id: string; impact: string | null; nodes: number; help: string }[] = [];
    for (let i = 0; i < RUNS; i++) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      // "Fast 4G" as Chrome's own preset: 9 Mbit/s down, 1.5 up, 60 ms.
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 60,
        downloadThroughput: (9 * 1024 * 1024) / 8,
        uploadThroughput: (1.5 * 1024 * 1024) / 8,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const scripts = new Set<string>();
      let jsBytes = 0;
      cdp.on("Network.responseReceived", (e) => {
        if (e.type === "Script") scripts.add(e.requestId);
      });
      cdp.on("Network.loadingFinished", (e) => {
        if (scripts.has(e.requestId)) jsBytes += e.encodedDataLength;
      });
      await page.addInitScript(() => {
        const w = window as unknown as { __lcp: number; __cls: number };
        w.__lcp = 0;
        w.__cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) w.__lcp = e.startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as {
            value: number;
            hadRecentInput: boolean;
          }[])
            if (!e.hadRecentInput) w.__cls += e.value;
        }).observe({ type: "layout-shift", buffered: true });
      });
      const res = await page.goto(base + path, { waitUntil: "networkidle", timeout: 90_000 });
      status = res?.status() ?? 0;
      await page.waitForTimeout(1500);
      const m = await page.evaluate(() => {
        const w = window as unknown as { __lcp: number; __cls: number };
        return { lcp: w.__lcp, cls: w.__cls };
      });
      lcp.push(m.lcp);
      cls.push(m.cls);
      js.push(jsBytes);
      if (i === 0) {
        await page.addScriptTag({ content: axe });
        violations = await page.evaluate(async () => {
          const r = await (
            window as unknown as {
              axe: {
                run: (
                  c: unknown,
                  o: unknown,
                ) => Promise<{
                  violations: Array<{
                    id: string;
                    impact: string | null;
                    help: string;
                    nodes: unknown[];
                  }>;
                }>;
              };
            }
          ).axe.run(document, {
            runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
          });
          return r.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.length,
            help: v.help,
          }));
        });
      }
      await context.close();
    }
    rows.push(
      `| \`${path}\` | ${status} | ${(median(lcp) / 1000).toFixed(2)} s | ${median(cls).toFixed(3)} | ${Math.round(median(js) / 1024)} kB | ${violations.length === 0 ? "none" : violations.map((v) => `${v.id} (${v.nodes})`).join(", ")} |`,
    );
    for (const v of violations)
      findings.push(
        `- \`${path}\`: **${v.id}** (${v.impact ?? "unrated"}, ${v.nodes} place${v.nodes === 1 ? "" : "s"}): ${v.help}`,
      );
  }
  await browser.close();

  const times: number[] = [];
  let healthStatus = 0;
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    const r = await fetch(`${base}/api/health`, { cache: "no-store" });
    await r.arrayBuffer();
    healthStatus = r.status;
    times.push(performance.now() - t);
  }

  const now = new Date();
  console.log(`# Baseline of the public pages, measured ${now.toISOString().slice(0, 16)} UTC

Site: ${base}. Measured from g-latitudee7470 over its own connection, in a
headless browser: 390×844, CPU slowed 4×, network shaped to Chrome's "Fast 4G"
(9 Mbit/s down, 60 ms). Median of ${RUNS} loads per page. The machine was under
load from other work while this ran, so treat the paint times as an upper
bound.

| Page | Answer | Largest contentful paint | Layout shift | JavaScript sent | Accessibility findings (axe, WCAG 2.2 A and AA) |
|---|---|---|---|---|---|
${rows.join("\n")}

\`GET /api/health\`, 20 calls from the same machine (so the times include the
network from here to the server): answer ${healthStatus}, p50 ${Math.round(pct(times, 50))} ms, p95 ${Math.round(pct(times, 95))} ms.

## Findings to fix

${findings.length ? findings.join("\n") : "None."}

## Against the proposed budgets (PRD section 5, item 13)

- Largest contentful paint at most 2.5 s: ${rows.length} pages measured; see the column.
- JavaScript per route at most 200 kB: see the column.
- These are single-machine lab readings, not the 75th percentile of real
  visits. They are a baseline to compare the release against, measured the
  same way.
`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
