/**
 * Measures the signed-in screens on a phone profile, after page-shots.ts has
 * taken its pictures (R22). One page at a time: a second one would share the
 * processor and be measured too. Writes OUT/vitals.md and OUT/vitals.json.
 */
import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContextOptions } from "playwright";
import { median, vitalsReport, type EndpointTimes, type PageVitals } from "./vitals-report";

const SCREENS = [
  ["Inbox", "/inbox"],
  ["Projects", "/projects"],
  ["Terminal", "/terminal"],
  ["Loki", "/loki"],
  ["Compute", "/compute"],
] as const;
const READS = ["/api/v1/inbox", "/api/v1/status", "/api/health"];
const VISITS = 3;
const CALLS = 20;

type Seen = { lcp: number; cls: number; taps: number[] };

async function visit(
  browser: Browser,
  url: string,
  storageState: BrowserContextOptions["storageState"],
): Promise<Seen & { js: number }> {
  const context = await browser.newContext({
    storageState,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    // Chrome's own "Fast 4G": 9 Mbit/s down, 1.5 up, 60 ms.
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 60,
      downloadThroughput: (9 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const scripts = new Set<string>();
    let js = 0;
    cdp.on("Network.responseReceived", (e) => {
      if (e.type === "Script") scripts.add(e.requestId);
    });
    cdp.on("Network.loadingFinished", (e) => {
      if (scripts.has(e.requestId)) js += e.encodedDataLength;
    });
    await page.addInitScript(() => {
      const seen = { lcp: 0, cls: 0, taps: [] as number[] };
      (window as unknown as { seen: typeof seen }).seen = seen;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) seen.lcp = e.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as {
          value: number;
          hadRecentInput: boolean;
        }[])
          if (!e.hadRecentInput) seen.cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) seen.taps.push(e.duration);
      }).observe({
        type: "event",
        buffered: true,
        durationThreshold: 16,
      } as PerformanceObserverInit);
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    // Live screens hold a stream open, so the network may never be idle.
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    // The page's own margin: nothing is there to open, and the time it takes
    // to answer is still the main thread's.
    for (let i = 0; i < 3; i++) {
      await page.touchscreen.tap(2, 420);
      await page.waitForTimeout(400);
    }
    const seen = await page.evaluate(() => (window as unknown as { seen: Seen }).seen);
    return { ...seen, js };
  } finally {
    await context.close();
  }
}

export async function measureVitals(input: {
  browser: Browser;
  base: string;
  out: string;
  owner: BrowserContextOptions["storageState"];
}): Promise<void> {
  const { browser, base, out, owner } = input;
  const pages: PageVitals[] = [];
  const failed: string[] = [];
  for (const [name, route] of SCREENS) {
    try {
      const visits: Awaited<ReturnType<typeof visit>>[] = [];
      for (let i = 0; i < VISITS; i++) visits.push(await visit(browser, base + route, owner));
      const taps = visits.flatMap((v) => v.taps);
      pages.push({
        name,
        lcp: median(visits.map((v) => v.lcp)),
        cls: median(visits.map((v) => v.cls)),
        tap: taps.length > 0 ? Math.max(...taps) : null,
        js: median(visits.map((v) => v.js)),
      });
    } catch (e) {
      failed.push(`${name}: ${String(e).slice(0, 160)}`);
    }
  }
  const endpoints: EndpointTimes[] = [];
  const reader = await browser.newContext({ storageState: owner });
  for (const route of READS) {
    try {
      const times: EndpointTimes = { path: route, status: 0, ms: [] };
      for (let i = 0; i < CALLS; i++) {
        const from = performance.now();
        const answer = await reader.request.get(base + route);
        await answer.body();
        times.ms.push(performance.now() - from);
        times.status = answer.status();
      }
      endpoints.push(times);
    } catch (e) {
      failed.push(`${route}: ${String(e).slice(0, 160)}`);
    }
  }
  await reader.close();
  const report = vitalsReport({ pages, endpoints, failed, at: new Date(), visits: VISITS });
  fs.writeFileSync(path.join(out, "vitals.md"), report);
  fs.writeFileSync(path.join(out, "vitals.json"), JSON.stringify({ pages, endpoints }, null, 1));
  console.log(report);
}
