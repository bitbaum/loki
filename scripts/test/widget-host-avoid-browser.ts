// The feedback tab on real host pages, in a real browser: it stays in its one
// place whatever the page is made of, the page's own controls keep their
// clicks, and the host contract (data-fc-avoid / data-fc-place) and the
// Loki.hide()/show() switch are honoured. Several fixtures are pages an earlier
// button was wrong on. Same place for visitor and owner, dragging and the
// keyboard: widget-tab-browser.ts.
//
// The bundle under test is built from widget/main.ts exactly as `build:widget`
// does, and served with a mocked boot endpoint, so nothing touches the network.
// Run: npx tsx scripts/test/widget-host-avoid-browser.ts
//
// Needs Chromium. CI installs it (ci.yml); a machine without it skips with a
// reason — except under CI, where a missing browser is a failure, because a
// gate that silently skips everywhere it runs is no gate.
import { readFileSync } from "fs";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { BROKEN_WORDS_SOURCE } from "@bitbaum/chatkit/audit";
import { PALETTE } from "../../src/lib/palette";
import { buildWidgetChat } from "../build-widget-chat";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

const ORIGIN = "http://host.fixture";

async function widgetBundle(): Promise<string> {
  if (process.env.WIDGET_JS) return readFileSync(process.env.WIDGET_JS, "utf8");
  const out = await build({
    entryPoints: ["widget/main.ts"],
    bundle: true,
    format: "iife",
    write: false,
    logLevel: "silent",
  });
  return out.outputFiles[0].text;
}

/** The chat chunk (public/widget-chat.js), built as `build:widget` builds it. */
async function chatBundle(): Promise<string> {
  const out = await buildWidgetChat({ write: false });
  return out.outputFiles[0].text;
}
let chatJs = "";

const page = (body: string, htmlAttrs = "", scriptAttrs = "") => `<!doctype html>
<html ${htmlAttrs}><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;font:16px/1.4 sans-serif} p{margin:0 0 12px}</style></head>
<body>${body}
<script src="${ORIGIN}/widget.js" data-fc-project="fcw_fixture" ${scriptAttrs} async></script>
</body></html>`;

const filler = Array.from({ length: 40 }, (_, i) => `<p>Row ${i} of body text.</p>`).join("");

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function open(browser: Browser, html: string, width: number, height: number, js: string) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/widget.js") {
      return route.fulfill({ body: js, contentType: "text/javascript" });
    }
    if (url.pathname === "/widget-chat.js") {
      return route.fulfill({ body: chatJs, contentType: "text/javascript" });
    }
    if (url.pathname === "/api/widget-boot") {
      return route.fulfill({
        body: JSON.stringify({
          active: true,
          placement: { corner: "bottom-right", offsetX: 16, offsetY: 16, autoAvoid: true },
          theme: PALETTE.widget,
        }),
        contentType: "application/json",
      });
    }
    return route.fulfill({ body: html, contentType: "text/html" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() =>
    Boolean(document.getElementById("loki-feedback-host")?.shadowRoot?.querySelector(".fab")),
  );
  await settle(p);
  return { p, close: () => ctx.close() };
}

/** Past one mutation-throttle window and the slide to a new height. */
const settle = (p: Page) => p.waitForTimeout(600);

async function fab(p: Page): Promise<(Box & { visible: boolean }) | null> {
  return p.evaluate(() => {
    const el = document.getElementById("loki-feedback-host")?.shadowRoot?.querySelector(".fab");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      visible: cs.visibility !== "hidden" && cs.display !== "none",
    };
  });
}

/** At its home: flush right, vertically centred, 44px to hit. */
const isHome = (f: (Box & { visible: boolean }) | null, vw: number, vh: number) =>
  !!f &&
  f.visible &&
  Math.round(f.right) === vw &&
  Math.round(f.right - f.left) === 44 &&
  Math.abs((f.top + f.bottom) / 2 - vh / 2) <= 1;

async function box(p: Page, sel: string): Promise<Box> {
  return p.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  });
}

const overlap = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Does a click at the centre of `sel` reach `sel`? The user-visible truth. */
async function clickReaches(p: Page, sel: string): Promise<boolean> {
  return p.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return hit === el || el.contains(hit);
  });
}

async function main() {
  let browser: Browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    const why = err instanceof Error ? err.message.split("\n")[0] : String(err);
    if (process.env.CI) {
      console.error(`✗ Chromium is required under CI and could not launch: ${why}`);
      process.exit(1);
    }
    console.log(`↷ skipped: no Chromium on this machine (${why}). CI runs it.`);
    process.exit(0);
  }
  const js = await widgetBundle();
  chatJs = await chatBundle();

  try {
    // 1. Nothing special on the page: its home.
    {
      const { p, close } = await open(browser, page(filler), 1440, 900, js);
      ok(isHome(await fab(p), 1440, 900), "clean page: the middle of the right edge");
      await close();
    }

    // 1b. Loki's /sign-in at 390: a column of buttons and fields down to the
    //     bottom.
    {
      const html = page(
        `<h1 style="text-align:center;margin:24px 0 0">Welcome back</h1>
         <p style="text-align:center;margin:8px 0 0">Sign in to your account.</p>
         <div style="height:160px"></div>
         <p id="divider" style="text-align:center;margin:0 0 8px">or sign in with your email address instead</p>
         <div style="background:#f4f4f4;padding:16px;min-height:100vh">
           ${["OrangeCat", "GitHub", "Google", "X", "Apple", "Microsoft", "Slack", "Discord"]
             .map(
               (t) =>
                 `<button style="display:block;width:100%;height:48px;margin:0 0 12px">Continue with ${t}</button>`,
             )
             .join("")}
           <input style="display:block;width:100%;height:48px;margin:0 0 12px" placeholder="Email">
           <input style="display:block;width:100%;height:48px;margin:0 0 12px" placeholder="Password">
           <button id="submit" style="display:block;width:100%;height:48px">Sign in</button>
         </div>`,
      );
      const { p, close } = await open(browser, html, 390, 844, js);
      ok(isHome(await fab(p), 390, 844), "sign-in: the same place");
      ok(await clickReaches(p, "button"), "sign-in: the first provider button receives its click");
      await close();
    }

    // 2. substrata /atlas at 390: a full-width bottom sheet with a scrolling
    //    body and a tab bar under it. The sheet's close button happens to be at
    //    the edge, half way up: exactly where the tab lives. The tab does not
    //    guess, so the page marks the button, and the tab steps past it.
    {
      const html = page(
        `${filler}<nav id="tabbar" style="position:fixed;left:0;right:0;bottom:0;height:64px;background:#eee;display:flex">
          ${["Bottlenecks", "Map", "Markets", "News", "More"]
            .map((t) => `<a href="#${t}" style="flex:1;display:grid;place-items:center">${t}</a>`)
            .join("")}</nav>
         <section id="sheet" style="position:fixed;left:0;right:0;bottom:64px;height:46vh;background:#fff;border-top:1px solid #ccc;overflow-y:auto">
           ${filler}<button id="sheet-btn" data-fc-avoid style="position:absolute;right:8px;top:8px;width:44px;height:44px">×</button>
         </section>`,
      );
      const { p, close } = await open(browser, html, 390, 844, js);
      const f = await fab(p);
      ok(!!f && f.visible && f.right === 390, "sheet: on its edge");
      ok(!!f && !overlap(f, await box(p, "#tabbar")), "sheet: off the tab bar");
      ok(await clickReaches(p, "#sheet-btn"), "sheet: the sheet's own button receives its click");
      ok(
        await clickReaches(p, "#tabbar a:last-child"),
        "sheet: the tab bar's last tab receives its click",
      );
      await close();
    }

    // 3. OrangeCat /messages (18 days of a covered Send): a composer whose Send
    //    button sits exactly in the corner at desktop width.
    {
      const html = page(
        `${filler}<form style="position:fixed;left:0;right:0;bottom:0;padding:12px 16px;background:#fafafa;display:flex;gap:8px">
           <input style="flex:1;height:40px" placeholder="Message"><button id="send" style="width:72px;height:40px">Send</button></form>`,
      );
      const { p, close } = await open(browser, html, 1440, 900, js);
      ok(await clickReaches(p, "#send"), "composer: Send receives its click at 1440");
      ok(isHome(await fab(p), 1440, 900), "composer: the same place");
      await close();
    }

    // 4. A host's own Ask button in the corner (substrata, 2026-10-17: two
    //    assistants drawn as one tower). The corner is the site's.
    for (const [w, hgt] of [
      [390, 760],
      [1440, 900],
    ] as const) {
      const html = page(
        `${filler}<div style="position:fixed;right:20px;bottom:84px"><button id="ask" style="width:64px;height:48px;border-radius:24px">Ask</button></div>
         <nav id="tabbar" style="position:fixed;left:0;right:0;bottom:0;height:64px;background:#eee;display:flex">
           ${["Home", "Map", "More"].map((t) => `<a href="#${t}" style="flex:1;display:grid;place-items:center">${t}</a>`).join("")}</nav>`,
      );
      const { p, close } = await open(browser, html, w, hgt, js);
      const f = await fab(p);
      ok(await clickReaches(p, "#ask"), `ask button ${w}: receives its click`);
      ok(isHome(f, w, hgt), `ask button ${w}: the same place`);
      ok(!!f && !overlap(f, await box(p, "#tabbar")), `ask button ${w}: off the tab bar`);
      await close();
    }

    // 5. data-fc-avoid: the page's own word is the one thing that moves the tab
    //    along its edge, also for an overlay no click would find, also when it
    //    arrives later, and only as far as needed.
    {
      const mark = (style: string) =>
        `<div id="legend" data-fc-avoid style="position:fixed;right:0;width:220px;pointer-events:none;background:#ddd;${style}">Legend</div>`;
      const { p, close } = await open(
        browser,
        page(filler + mark("top:430px;height:220px")),
        1440,
        900,
        js,
      );
      let f = await fab(p);
      ok(!!f && f.visible && f.right === 1440, "data-fc-avoid: still on its edge");
      ok(!!f && !overlap(f, await box(p, "#legend")), "data-fc-avoid: never overlapped");
      ok(!!f && f.bottom >= 400, "data-fc-avoid: moved no further than needed");
      await p.evaluate(() => document.getElementById("legend")?.remove());
      await settle(p);
      ok(isHome(await fab(p), 1440, 900), "data-fc-avoid gone: home again");
      await p.evaluate(
        (html) => document.body.insertAdjacentHTML("beforeend", html),
        mark("top:300px;height:200px"),
      );
      await settle(p);
      f = await fab(p);
      ok(!!f && !overlap(f, await box(p, "#legend")), "data-fc-avoid arriving later: stepped past");
      await close();
    }
    // 5b. A marked bottom bar stays clear of a tab dragged down to it.
    {
      const { p, close } = await open(
        browser,
        page(
          `${filler}<nav id="bar" data-fc-avoid style="position:fixed;left:0;right:0;bottom:0;height:200px;background:#ddd">Bar</nav>`,
        ),
        390,
        844,
        js,
      );
      const start = (await fab(p))!;
      await p.mouse.move(370, (start.top + start.bottom) / 2);
      await p.mouse.down();
      await p.mouse.move(370, 830, { steps: 6 });
      await p.mouse.up();
      await settle(p);
      const f = (await fab(p))!;
      ok(
        f.top > start.top && !overlap(f, await box(p, "#bar")),
        "a marked bar: dragged onto it, above it",
      );
      await close();
    }

    // 6. data-fc-place on <html>: the host names the side.
    {
      const { p, close } = await open(browser, page(filler, 'data-fc-place="left"'), 1440, 900, js);
      const f = await fab(p);
      ok(!!f && f.visible && f.left === 0, 'data-fc-place="left" on <html>: the left edge');
      ok(!!f && (f.top + f.bottom) / 2 === 450, "…in the middle of it");
      await close();
    }

    // 7. data-fc-place="hidden" on a page region, mounted and unmounted at
    //    runtime (SPA route): hidden while present, back when gone — which
    //    also proves the DOM-mutation re-check.
    {
      const { p, close } = await open(browser, page(filler), 1440, 900, js);
      await p.evaluate(() => {
        const region = document.createElement("main");
        region.id = "checkout";
        region.setAttribute("data-fc-place", "hidden");
        region.textContent = "Checkout";
        document.body.prepend(region);
      });
      await settle(p);
      ok((await fab(p))?.visible === false, 'data-fc-place="hidden" region: launcher hidden');
      await p.evaluate(() => document.getElementById("checkout")?.remove());
      await settle(p);
      ok((await fab(p))?.visible === true, "region removed: launcher back without a reload");
      await close();
    }

    // 7b. The Terminal's contract (loki#1037): the page hides the launcher with
    //     data-fc-place="hidden" and opens the panel from its own header via
    //     Loki.report(). The panel must open without a launcher, and closing it
    //     must not bring the launcher back over the terminal.
    {
      const { p, close } = await open(browser, page(filler), 390, 844, js);
      await p.evaluate(() => {
        const pane = document.createElement("main");
        pane.setAttribute("data-fc-place", "hidden");
        pane.textContent = "terminal";
        document.body.prepend(pane);
      });
      await settle(p);
      ok((await fab(p))?.visible === false, "terminal page: launcher hidden");
      const panelOpen = () =>
        p.evaluate(() => {
          const panel = document
            .getElementById("loki-feedback-host")
            ?.shadowRoot?.querySelector(".panel");
          return !!panel && panel.getClientRects().length > 0;
        });
      await p.evaluate(() => (window as unknown as { Loki: { report(): void } }).Loki.report());
      await settle(p);
      ok(await panelOpen(), "terminal page: Loki.report() opens the panel without a launcher");
      await p.evaluate(() =>
        (
          document
            .getElementById("loki-feedback-host")
            ?.shadowRoot?.querySelector('[aria-label="Close"]') as HTMLButtonElement | null
        )?.click(),
      );
      await settle(p);
      ok(!(await panelOpen()), "terminal page: the panel closes");
      ok(
        (await fab(p))?.visible === false,
        "terminal page: closing the panel keeps the launcher hidden",
      );
      await close();
    }

    // 7c. A region that arrives while the panel is open counts when it closes.
    {
      const { p, close } = await open(browser, page(filler), 1440, 900, js);
      await p.evaluate(() => (window as unknown as { Loki: { report(): void } }).Loki.report());
      await p.evaluate(() => {
        const region = document.createElement("main");
        region.setAttribute("data-fc-place", "hidden");
        region.textContent = "Checkout";
        document.body.prepend(region);
      });
      await settle(p);
      await p.keyboard.press("Escape");
      ok((await fab(p))?.visible === false, "hidden region behind the open panel: no tab after it");
      await close();
    }

    // 8. A sheet that arrives later, a new address, time: none of them moves it.
    {
      const { p, close } = await open(browser, page(filler), 390, 844, js);
      await p.evaluate(() => {
        const s = document.createElement("section");
        s.style.cssText =
          "position:fixed;left:0;right:0;bottom:0;height:70vh;background:#fff;overflow-y:auto";
        s.innerHTML = Array.from({ length: 30 }, (_, i) => `<p>Late row ${i}</p>`).join("");
        document.body.append(s);
        history.pushState(null, "", "/next");
      });
      await p.waitForTimeout(3000);
      ok(isHome(await fab(p), 390, 844), "a late sheet and a new address: the same place");
      await close();
    }

    // 8b. Scrolling never moves or fades the launcher.
    {
      const html = page(
        `${filler}${filler}<button id="mid" style="position:absolute;right:0;top:1400px;width:200px;height:200px">mid</button>`,
      );
      const { p, close } = await open(browser, html, 390, 844, js);
      const before = await fab(p);
      for (const y of [400, 900, 1300]) {
        await p.evaluate((yy) => window.scrollTo(0, yy), y);
        await p.waitForTimeout(150);
        const op = await p.evaluate(() => {
          const el = document
            .getElementById("loki-feedback-host")
            ?.shadowRoot?.querySelector(".fab");
          return el ? Number(getComputedStyle(el).opacity) : 0;
        });
        ok(op === 1, `scroll ${y}: launcher fully opaque`);
      }
      await settle(p);
      const after = await fab(p);
      ok(
        !!before && !!after && before.top === after.top && before.left === after.left,
        "scroll: launcher did not move",
      );
      await close();
    }

    // 9. A page that is one wall of controls: still there, still in its place.
    {
      const grid = Array.from(
        { length: 400 },
        (_, i) => `<button style="width:48px;height:48px;margin:0">${i}</button>`,
      ).join("");
      const html = page(
        `<div style="position:fixed;inset:0;display:flex;flex-wrap:wrap;overflow:hidden">${grid}</div>`,
      );
      const { p, close } = await open(browser, html, 390, 844, js);
      ok(isHome(await fab(p), 390, 844), "wall of controls: the same place");
      await close();
    }

    // 10. data-fc-place="tab", from when there were other shapes: accepted, and
    //     it changes nothing, on arrival or on leaving.
    {
      const { p, close } = await open(browser, page(filler), 1440, 900, js);
      await p.evaluate(() => {
        const pane = document.createElement("main");
        pane.id = "pane";
        pane.setAttribute("data-fc-place", "tab");
        pane.textContent = "terminal";
        document.body.prepend(pane);
      });
      await settle(p);
      ok(isHome(await fab(p), 1440, 900), 'data-fc-place="tab": the same place');
      await p.evaluate(() => document.getElementById("pane")?.remove());
      await settle(p);
      ok(isHome(await fab(p), 1440, 900), "region gone: the same place");
      await close();
    }

    // 11. The host's own switch: Loki.hide() / Loki.show() / Loki.hidden, and
    //     the event a host's toggle listens to.
    {
      const { p, close } = await open(browser, page(filler), 1440, 900, js);
      const events = await p.evaluate(async () => {
        const seen: boolean[] = [];
        window.addEventListener("loki:visibility", (e) =>
          seen.push((e as CustomEvent<{ hidden: boolean }>).detail.hidden),
        );
        const api = (window as unknown as { Loki: { hide(): void; show(): void; hidden: boolean } })
          .Loki;
        api.hide();
        const afterHide = api.hidden;
        await new Promise((r) => setTimeout(r, 50));
        return { seen, afterHide };
      });
      ok(events.afterHide === true, "Loki.hide(): hidden is true");
      ok(events.seen.join() === "true", "Loki.hide(): one loki:visibility event, hidden");
      ok((await fab(p))?.visible === false, "Loki.hide(): the launcher is gone");
      await p.evaluate(() => (window as unknown as { Loki: { show(): void } }).Loki.show());
      await settle(p);
      ok((await fab(p))?.visible === true, "Loki.show(): the launcher is back");
      ok(
        await p.evaluate(
          () => (window as unknown as { Loki: { hidden: boolean } }).Loki.hidden === false,
        ),
        "Loki.show(): hidden is false",
      );
      await close();
    }

    // 12. The panel's words at 390, drawn by the shared chat (data-fc-chat="kit",
    //     widget/chat/): no word cut across two lines. A word may wrap; "Di /
    //     re / ct / or / y" is five syllables nobody wrote (Substrata's answer
    //     table, 2026-10-22). The measure is chatkit's own
    //     (`@bitbaum/chatkit/audit`), the same one `audit:responsive` runs on
    //     every page — one definition of "cut" for the app and the widget.
    //     The chunk is served from the same mocked origin, built as
    //     `build:widget` builds it, so this proves the panel a visitor opens.
    //     Mutation-proven: `word-break: break-all` on the panel's children
    //     fails it with the greeting, the starters and the mode labels listed.
    {
      const { p, close } = await open(
        browser,
        page(filler, "", 'data-fc-chat="kit"'),
        390,
        844,
        js,
      );
      await p.evaluate(() => (window as unknown as { Loki: { report(): void } }).Loki.report());
      const kitMounted = await p
        .waitForFunction(
          () =>
            Boolean(
              document.getElementById("loki-feedback-host")?.shadowRoot?.querySelector(".fc-kit"),
            ),
          undefined,
          { timeout: 10_000 },
        )
        .then(() => true)
        .catch(() => false);
      ok(kitMounted, "kit chat at 390: the panel draws its conversation with chatkit");
      await settle(p);
      const cut = (await p.evaluate(
        `(${BROKEN_WORDS_SOURCE})(document.getElementById("loki-feedback-host").shadowRoot.querySelector(".panel"))`,
      )) as string[];
      ok(
        cut.length === 0,
        `kit chat at 390: no word cut across two lines — ${[...new Set(cut)].map((w) => `"${w}"`).join(", ")}`,
      );
      await close();
    }
  } finally {
    await browser.close();
  }

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
