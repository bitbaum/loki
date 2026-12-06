/**
 * Walk the Terminal's Browser view as a first-time user, at 390×844 and
 * 1280×800, with a REAL browser behind it: `/api/browser/live` and
 * `/api/browser/input` are answered here by lib/bot-browser-live itself, so
 * typing an address opens a real page in a real Chromium and the screen you
 * see is its screencast. Every other endpoint is the Terminal walk's fixture
 * (scripts/walk/terminal-first-time-walk.ts).
 *
 * The access check the routes make (`cloudBuilderAllowed`) and the browser
 * check are the walk's to set per scenario, so the refusals can be seen too.
 *
 *   npx tsx scripts/walk/browser-first-time-walk.ts <out dir> [prefix]
 *
 * Needs the network for the page it opens (example.com).
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { SCENARIOS, answer, bundleTerminalPage, measure } from "./terminal-first-time-walk";
import { personBrowserStep, watchBotBrowser } from "../../src/lib/bot-browser-live";
import { botBrowsersOf, closeSession } from "../../src/lib/bot-browser";
import {
  browserUnavailableFrame,
  type BrowserLiveFrame,
} from "../../src/lib/bot-browser-live-rules";

const USER = "walk-first-time-user";

async function closeAllBotBrowsers() {
  for (const s of botBrowsersOf(USER)) await closeSession(s, "closed");
}

type Access = { allowed: boolean };
let access: Access = { allowed: true };

/** What the live stream says before any browser is open (the route's own rule). */
function idleFrame(): BrowserLiveFrame {
  return browserUnavailableFrame(access) ?? { state: "closed", reason: "none" };
}

function serveLive(res: http.ServerResponse) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
  const send = (event: string, data: unknown) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  let watching: { key: string | null; stop: () => void } = { key: null, stop: () => {} };
  const onFrame = (f: BrowserLiveFrame) => {
    if (f.state === "closed") {
      watching.stop();
      watching = { key: null, stop: () => {} };
      if (f.reason === "none") return send("frame", idleFrame());
    }
    send("frame", f);
  };
  void watchBotBrowser(USER, null, onFrame).then((w) => {
    watching = w;
    send("ready", { key: w.key });
  });
  const follow = setInterval(() => {
    if (watching.key || botBrowsersOf(USER).length === 0) return;
    void watchBotBrowser(USER, null, onFrame).then((w) => (watching = w));
  }, 500);
  res.on("close", () => {
    clearInterval(follow);
    watching.stop();
  });
}

async function serveInput(req: http.IncomingMessage, res: http.ServerResponse) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || "{}") as { key?: string; action: never };
  const json = (status: number, data: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (!access.allowed) {
    return json(403, {
      error: "The browser runs on the cloud builder, which is private for this account.",
    });
  }
  try {
    const r = await personBrowserStep(USER, body.key ?? null, body.action);
    return r.ok ? json(200, { ok: true, key: r.key }) : json(409, { ok: false, error: r.error });
  } catch (e) {
    // What Next.js does with a throw in a route: a bare 500.
    console.log("input threw:", e instanceof Error ? e.message.split("\n")[0] : e);
    res.writeHead(500);
    res.end("Internal Server Error");
  }
}

async function main() {
  const out = path.resolve(process.argv[2] ?? ".tmp/browser-walk");
  const prefix = process.argv[3] ?? "browser";
  fs.mkdirSync(out, { recursive: true });
  const { js, html } = await bundleTerminalPage();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://walk");
    if (url.pathname === "/api/browser/live") return serveLive(res);
    if (url.pathname === "/api/browser/input" && req.method === "POST")
      return void serveInput(req, res);
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;

  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const report: string[] = [];
  try {
    for (const [vw, vh, mobile] of [
      [390, 844, true],
      [1280, 800, false],
    ] as const) {
      let step = 0;
      const ctx = await browser.newContext({
        viewport: { width: vw, height: vh },
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: mobile ? 2 : 1,
      });
      const page: Page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => {
        (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "production" } };
        localStorage.clear();
      });
      let scenario = SCENARIOS.ownerLive;
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith("/api/browser/")) return route.continue();
        if (url.pathname.startsWith("/api/")) {
          const a = answer(
            { ...scenario, cloudAllowed: scenario.cloudAllowed && access.allowed },
            url,
          );
          if (a.sse)
            return route.fulfill({ status: 200, contentType: "text/event-stream", body: a.sse });
          return route.fulfill({
            status: a.status ?? 200,
            contentType: "application/json",
            body: JSON.stringify(a.body),
          });
        }
        return route.fulfill({ contentType: "text/html", body: html });
      });
      const open = async (query: string) => {
        await page.goto(`http://127.0.0.1:${port}/terminal${query}`);
        await page.addScriptTag({ content: js });
        await page.waitForTimeout(1500);
      };
      const shot = async (label: string, wait = 400) => {
        step += 1;
        const file = `${prefix}-${vw}-${String(step).padStart(2, "0")}-${label}.png`;
        await page.waitForTimeout(wait);
        await page.screenshot({ path: path.join(out, file) });
        const m = await measure(page);
        report.push(
          `## ${vw} · ${String(step).padStart(2, "0")} ${label}`,
          `file: ${file}`,
          `overflow: ${m.overflow}`,
          `under 44px: ${m.small.length ? m.small.join("; ") : "none"}`,
          "text:",
          ...m.text.split("\n").map((l) => `  ${l}`),
          "",
        );
      };
      const address = () => page.getByRole("textbox", { name: /address/i }).first();

      // 1. The owner, a session open, switches to Browser: nothing open yet.
      access = { allowed: true };
      scenario = SCENARIOS.ownerLive;
      await open("?project=orangecat&view=browser");
      await shot("empty");
      // 2. Types an address the way a first-time user would, and sends it.
      if (await address().count()) {
        await address().click();
        await address().fill("example.com");
        await shot("typed");
        const go = page.getByRole("button", { name: /^(open|go)$/i }).first();
        if (await go.count()) await go.click();
        else await address().press("Enter");
        await page.waitForTimeout(500);
        await shot("opening", 0);
        // 3. The live page.
        await page.waitForTimeout(5000);
        await shot("live-page");
        // 4. Click a link on the page itself.
        const stage = page.locator(".ui-screen-live img, .ui-screen-live canvas").first();
        if (await stage.count()) {
          const box = await stage.boundingBox();
          // example.com's one link sits under the text, at about 37% of the width
          // of its 1280-wide page and 43% of its height.
          if (box) await page.mouse.click(box.x + box.width * 0.37, box.y + box.height * 0.43);
          await page.waitForTimeout(5000);
          await shot("after-click");
        } else report.push(`!! ${vw}: no live page on screen`, "");
      } else report.push(`!! ${vw}: no address field on screen`, "");
      await closeAllBotBrowsers();
      await page.waitForTimeout(800);

      // 5. A bad address.
      await open("?project=orangecat&view=browser");
      if (await address().count()) {
        await address().fill("no-such-place.invalid");
        const go = page.getByRole("button", { name: /^(open|go)$/i }).first();
        if (await go.count()) await go.click();
        else await address().press("Enter");
        await page.waitForTimeout(4000);
        await shot("bad-address");
      }
      await closeAllBotBrowsers();

      // 6. The browser cannot start on this Loki (a missing library, a broken
      // install): the launch itself fails. /bin/false stands in for it.
      // Both the found browser and Playwright's own fall back fail: without
      // LD_LIBRARY_PATH neither finds its libraries in this sandbox.
      const libs = process.env.LD_LIBRARY_PATH;
      process.env.CHROME_PATH = "/bin/false";
      process.env.LD_LIBRARY_PATH = "/nonexistent";
      await open("?project=orangecat&view=browser");
      await shot("no-browser-installed");
      if (await address().count()) {
        await address().fill("example.com");
        const go = page.getByRole("button", { name: /^(open|go)$/i }).first();
        if (await go.count()) await go.click();
        else await address().press("Enter");
        await page.waitForTimeout(2500);
        await shot("no-browser-after-open");
      }
      delete process.env.CHROME_PATH;
      if (libs === undefined) delete process.env.LD_LIBRARY_PATH;
      else process.env.LD_LIBRARY_PATH = libs;

      // 7. An account the cloud is private for.
      access = { allowed: false };
      await open("?project=orangecat&view=browser");
      await shot("cloud-private");

      // 8. Nothing open on the cloud: the Browser row, then the browser.
      access = { allowed: true };
      scenario = SCENARIOS.customerIdle;
      await open("?view=browser");
      await shot("nothing-open-browser");

      if (errors.length) report.push(`!! ${vw} page errors:`, ...errors.map((e) => `  ${e}`), "");
      await ctx.close();
    }
  } finally {
    await browser.close();
    await closeAllBotBrowsers();
    server.close();
  }
  fs.writeFileSync(path.join(out, `${prefix}-measure.md`), report.join("\n"));
  console.log(`walk: shots in ${out}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
