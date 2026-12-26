/**
 * The feedback tab is the same thing on every site: same size, same place, for
 * a visitor and for the site's owner, on two very different host pages, phone
 * and desktop. It is moved by dragging or with the arrow keys, stays where it
 * was put, and never rests in a bottom corner, where a site's own chat lives.
 *
 * Before (2026-12): a corner button for visitors, a wide "Watching" pill for
 * the owner, an edge tab on crowded pages, each at a spot measured per page,
 * and the tab could not be moved at all.
 *
 * Run: npx tsx scripts/test/widget-tab-browser.ts   (needs Chromium; CI has it)
 * TAB_SHOTS=<folder> also writes a picture of each page.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { PALETTE } from "../../src/lib/palette";
import { BOTTOM_CLEAR, TAB_HEIGHT, TAB_WIDTH } from "../../widget/placement";

const ORIGIN = "http://host.fixture";
const words = "What happens next: read the update, then choose what to do. ";

/** A dark shop: full-width bottom bar, own chat bubble bottom right. */
const SHOP = `<style>html,body{margin:0;background:#0b0b0f;color:#eee;font:16px/1.6 Georgia,serif}
  main{max-width:900px;margin:auto;padding:24px}</style>
  <main><h1>Night market</h1>${`<p>${words.repeat(4)}</p>`.repeat(24)}</main>
  <button id="chat" style="position:fixed;right:20px;bottom:84px;width:60px;height:60px;border-radius:30px">Ask</button>
  <nav id="bar" style="position:fixed;left:0;right:0;bottom:0;height:64px;background:#222;display:flex">
    ${["Home", "Map", "More"].map((t) => `<a href="#${t}" style="flex:1;display:grid;place-items:center;color:#fff">${t}</a>`).join("")}</nav>`;
/** A light form page, controls to the edge, in quirks-free plain CSS. */
const OFFICE = `<style>html{font-size:62.5%}body{margin:0;background:#fff;color:#111;font:15px/1.4 Arial,sans-serif}
  button{transform:scale(1)} *{letter-spacing:.01em}</style>
  <header style="position:sticky;top:0;height:72px;background:#eef;padding:16px">Office of forms</header>
  <form style="padding:16px">${Array.from({ length: 30 }, (_, i) => `<label style="display:block;margin:0 0 12px">Field ${i}<input style="display:block;width:100%;height:44px;box-sizing:border-box"></label>`).join("")}
  <button type="button" id="send" style="width:100%;height:48px">Send</button></form>`;

let bundle = "";
type Who = "visitor" | "owner";

async function open(
  browser: Browser,
  body: string,
  who: Who,
  width: number,
  height: number,
  extra: { html?: string; corner?: string; touch?: boolean } = {},
) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: !!extra.touch });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript({ content: "globalThis.__name = (t) => t;" });
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (value: unknown) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/widget.js")
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    if (path === "/api/widget-boot")
      return json({
        active: true,
        theme: PALETTE.widget,
        themes: PALETTE.widgetThemes,
        placement: {
          corner: extra.corner ?? "bottom-right",
          offsetX: 16,
          offsetY: 16,
          autoAvoid: true,
        },
      });
    if (path === "/api/widget/owner/changes")
      return json({ owner: true, changes: [], known: [], visitors: 0 });
    if (path.startsWith("/api/")) return json({ ok: true, reply: "", changes: [] });
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en" ${extra.html ?? ""}><head><title>Host</title><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${body}
        <script src="${ORIGIN}/widget.js" data-fc-project="fcw_fixture" async></script></body></html>`,
    });
  });
  await page.goto(`${ORIGIN}/${who === "owner" ? "#loki-owner=test-owner" : ""}`);
  await ready(page);
  // The owner arrives with the panel open; the tab is what is left without it.
  if (who === "owner") {
    await page.locator("#loki-feedback-host .panel").waitFor();
    await page.keyboard.press("Escape");
  }
  await tab(page).waitFor({ state: "visible" });
  return { page, errors, close: () => ctx.close() };
}
const ready = (page: Page) =>
  page.waitForFunction(() => (window as unknown as { Loki?: { ready: boolean } }).Loki?.ready);
const tab = (page: Page) => page.locator("#loki-feedback-host .fab");
/** Where it rests, once the slide to a new height is over. */
async function rest(page: Page) {
  await page.waitForTimeout(300);
  const b = (await tab(page).boundingBox())!;
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}
const panelOpen = (page: Page) => page.locator("#loki-feedback-host .panel").count();
const centre = (b: { x: number; y: number; width: number; height: number }) => ({
  x: b.x + b.width / 2,
  y: b.y + b.height / 2,
});
async function dragTo(page: Page, x: number, y: number) {
  const from = centre(await rest(page));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}
const menuItems = (page: Page) =>
  page.locator("#loki-feedback-host .fabmenu-item:visible").allInnerTexts();

async function main() {
  bundle = (
    await build({ entryPoints: ["widget/main.ts"], bundle: true, write: false, format: "iife" })
  ).outputFiles[0].text;
  let browser: Browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    if (process.env.CI) throw error;
    console.log("↷ feedback tab skipped: Chromium unavailable; CI runs it");
    return;
  }
  const shots = process.env.TAB_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  try {
    // 1. One place, whoever looks and whatever the page is.
    for (const [width, height] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      for (const [name, body] of [
        ["shop", SHOP],
        ["office", OFFICE],
      ] as const) {
        for (const who of ["visitor", "owner"] as const) {
          const { page, errors, close } = await open(browser, body, who, width, height);
          const at = `${name}, ${who}, ${width}px`;
          const inner = await page.evaluate(() => document.documentElement.clientWidth);
          assert.deepEqual(
            await rest(page),
            {
              x: inner - TAB_WIDTH,
              y: (height - TAB_HEIGHT) / 2,
              width: TAB_WIDTH,
              height: TAB_HEIGHT,
            },
            `${at}: the middle of the right edge, one size`,
          );
          assert.equal(await tab(page).innerText(), "Feedback", `${at}: it says what it is`);
          const name_ = (await tab(page).getAttribute("aria-label")) ?? "";
          assert.match(name_, who === "owner" ? /^Feedback, Loki is watching/ : /^Send feedback$/);
          if (shots) await page.screenshot({ path: `${shots}/${name}-${who}-${width}.png` });
          await tab(page).click();
          assert.equal(await panelOpen(page), 1, `${at}: one tap opens Loki`);
          assert.deepEqual(errors, [], at);
          await close();
        }
      }
    }

    // 2. Drag: any height, either edge, never a bottom corner, remembered.
    for (const [width, height] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      const { page, close } = await open(browser, SHOP, "visitor", width, height);
      await dragTo(page, 30, 200);
      let at = await rest(page);
      assert.equal(at.x, 0, `${width}: dropped on the left, flush with the left edge`);
      assert.ok(
        Math.abs(at.y + TAB_HEIGHT / 2 - 200) < 2,
        `${width}: at the height it was dropped`,
      );
      assert.equal(await panelOpen(page), 0, `${width}: a drop is not a tap`);
      if (shots) await page.screenshot({ path: `${shots}/dragged-left-${width}.png` });
      await page.reload();
      await ready(page);
      assert.deepEqual(await rest(page), at, `${width}: still there after a reload`);
      for (const x of [20, width - 20]) {
        await dragTo(page, x, height - 5);
        at = await rest(page);
        assert.ok(
          at.y + at.height <= height - BOTTOM_CLEAR,
          `${width}: dragged into a bottom corner, it stops above it (${at.y})`,
        );
      }
      await tab(page).click();
      assert.equal(await panelOpen(page), 1, `${width}: moved, one tap still opens Loki`);
      await close();
    }

    // 3. The same with the keyboard.
    {
      const { page, close } = await open(browser, SHOP, "visitor", 1440, 900);
      const home = await rest(page);
      await tab(page).focus();
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      const up = await rest(page);
      assert.ok(up.y < home.y && up.x === home.x, "arrow up moves it up");
      await page.keyboard.press("ArrowLeft");
      const left = await rest(page);
      assert.ok(left.x === 0 && left.y === up.y, "arrow left takes the left edge, same height");
      for (let i = 0; i < 50; i++) await page.keyboard.press("ArrowDown");
      const low = await rest(page);
      assert.equal(low.y + low.height, 900 - BOTTOM_CLEAR, "arrow down stops above the corner");
      assert.equal(await page.evaluate(() => scrollY), 0, "the page does not scroll with it");
      await page.reload();
      await ready(page);
      assert.deepEqual(await rest(page), low, "remembered after a reload");
      await page.keyboard.press("Tab");
      await tab(page).focus();
      await page.keyboard.press("Enter");
      assert.equal(await panelOpen(page), 1, "Enter opens Loki");
      await close();
    }

    // 4. The menu: Talk for the owner only, Reset only once moved, and a
    //    keyboard can use it.
    {
      const { page, close } = await open(browser, OFFICE, "visitor", 390, 844);
      const home = await rest(page);
      await tab(page).click({ button: "right" });
      assert.deepEqual(await menuItems(page), ["Hide on this site"], "a visitor, not moved");
      await page.keyboard.press("Escape");
      assert.deepEqual(await menuItems(page), [], "Escape closes the menu");
      await page.keyboard.press("ArrowUp");
      assert.notDeepEqual(await rest(page), home, "and focus is back on the tab");
      await tab(page).click({ button: "right" });
      if (shots) await page.screenshot({ path: `${shots}/menu-visitor-390.png` });
      await page
        .locator("#loki-feedback-host")
        .getByRole("menuitem", { name: "Reset position" })
        .click();
      assert.deepEqual(await rest(page), home, "Reset position takes it home");
      await tab(page).click({ button: "right" });
      await tab(page).click();
      assert.equal(await panelOpen(page), 1, "a tap with the menu open opens Loki");
      assert.deepEqual(await menuItems(page), [], "and the menu does not stay on top of it");
      await close();
    }

    // 5. A finger: drag moves it, a long press opens the menu and nothing else,
    //    also when the finger trembles.
    {
      const { page, close } = await open(browser, OFFICE, "visitor", 390, 844, { touch: true });
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: string, x?: number, y?: number) =>
        cdp.send("Input.dispatchTouchEvent", {
          type: type as "touchStart",
          touchPoints: x === undefined ? [] : [{ x, y: y! }],
        });
      let at = centre(await rest(page));
      await touch("touchStart", at.x, at.y);
      for (let i = 1; i <= 8; i++) await touch("touchMove", at.x - i * 40, at.y - i * 20);
      await touch("touchEnd");
      const moved = await rest(page);
      assert.ok(moved.x === 0 && moved.y < 300, `a finger drags it (${JSON.stringify(moved)})`);
      assert.equal(await page.evaluate(() => scrollY), 0, "without scrolling the page");
      at = centre(moved);
      await touch("touchStart", at.x, at.y);
      await touch("touchMove", at.x + 2, at.y + 1);
      await page.waitForTimeout(700);
      await touch("touchEnd");
      await page.waitForTimeout(100);
      assert.deepEqual(await menuItems(page), ["Reset position", "Hide on this site"]);
      assert.equal(await panelOpen(page), 0, "letting go of a long press opens nothing");
      await close();
    }

    // 6. What was saved before there was one tab is still read, inside the band.
    {
      const { page, close } = await open(browser, SHOP, "visitor", 390, 844);
      const reopen = async (key: string, value: object) => {
        await page.evaluate(
          ([k, v]) => {
            localStorage.clear();
            localStorage.setItem(k, v);
          },
          [`${key}:fcw_fixture`, JSON.stringify(value)],
        );
        await page.reload();
        await ready(page);
        return rest(page);
      };
      const low = await reopen("fc-widget-drag", { side: "left", y: 1 });
      assert.ok(low.x === 0 && low.y + low.height === 844 - BOTTOM_CLEAR, "an old bottom drag");
      const corner = await reopen("fc-widget-pos", {
        corner: "bottom-left",
        offsetX: 16,
        offsetY: 16,
      });
      assert.ok(
        corner.x === 0 && corner.y > 200 && corner.y < 500,
        "an old corner choice: its side",
      );
      await close();
    }

    // 7. The operator's saved corner says which side, and nothing else.
    for (const corner of ["bottom-left", "top-left", "top-right"]) {
      const { page, close } = await open(browser, OFFICE, "visitor", 1440, 900, { corner });
      const at = await rest(page);
      assert.equal(at.x === 0, corner.endsWith("left"), `${corner}: its side`);
      assert.equal(at.y, (900 - TAB_HEIGHT) / 2, `${corner}: still the middle`);
      await close();
    }
    console.log("✓ one feedback tab: same place for everyone, movable, never in a bottom corner");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
