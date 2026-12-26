// What the owner's tab carries beyond a visitor's: the dot, the count, the
// newest remark over clear space only, and Talk in its menu. All of it in or
// beside the one tab: on 2026-10-23 a lone microphone floated over a phone's
// tab bar with no button next to it, so nothing here floats by itself.
// Run: npx tsx scripts/test/widget-launcher-talk-browser.ts
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

async function main() {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { createLauncher } from './widget/launcher';
        import { buildShadowCSS } from './widget/theme';
        import { PALETTE } from './src/lib/palette';
        const host = document.createElement('div');
        host.id = 'loki-feedback-host';
        document.body.append(host);
        const root = host.attachShadow({mode:'open'});
        const style = document.createElement('style');
        style.textContent = buildShadowCSS(PALETTE.widget);
        root.append(style);
        window.talks = 0; window.opened = 0; window.owner = true;
        window.fixture = createLauncher({root,host,token:'fixture',side:'right',
          onOpen:()=>{window.opened++},onHide:()=>{},
          talk:{offered:()=>window.owner,start:()=>{window.talks++}}});
      `,
    },
    bundle: true,
    write: false,
    format: "iife",
  });
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    if (process.env.CI) throw error;
    console.log("↷ the owner's tab skipped: Chromium unavailable; CI runs it");
    return;
  }
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent(`<style>body{margin:0;font:16px sans-serif}</style>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const root = page.locator("#loki-feedback-host");
    const fab = root.locator(".fab");
    const badge = root.locator(".fab-badge");
    const bubble = root.locator(".fab-bubble");
    const number = (name: string) => page.evaluate(`window.${name}`);
    const items = () => root.locator(".fabmenu-item:visible").allInnerTexts();
    const dot = () =>
      fab.evaluate((el) => {
        const cs = getComputedStyle(el.querySelector(".fab-icon")!, "::after");
        return cs.content === "none" ? null : cs.backgroundColor;
      });

    // 1. A visitor: no dot, no count.
    const visitor = await fab.boundingBox();
    assert.equal(await dot(), null, "a visitor's tab has no dot");
    assert.equal(await badge.isVisible(), false, "and no count");

    // 2. The owner: the same tab, with both, and the state in its name.
    await page.evaluate("window.fixture.setOwnerStatus({watching:true,unread:12})");
    assert.deepEqual(await fab.boundingBox(), visitor, "same size, same place");
    assert.equal(await badge.innerText(), "9+");
    const b = (await badge.boundingBox())!;
    assert.ok(b.x >= 0 && b.x + b.width <= 390, "the count is wholly on screen");
    assert.equal(await fab.getAttribute("aria-label"), "Feedback, Loki is watching, 12 new");
    const live = await dot();
    await page.evaluate("window.fixture.setOwnerStatus({watching:false,unread:0})");
    assert.notEqual(await dot(), live, "paused does not look like watching");
    assert.equal(await fab.getAttribute("aria-label"), "Feedback, Loki is paused");
    assert.equal(await badge.isVisible(), false, "nothing new, no count");

    // 3. Talk is the first thing in the menu, starts talking once, and does not
    //    open the panel. Nobody else is offered it.
    await fab.click({ button: "right" });
    assert.deepEqual(await items(), ["Talk", "Hide on this site"]);
    await root.getByRole("menuitem", { name: "Talk" }).click();
    assert.equal(await number("talks"), 1);
    assert.equal(await number("opened"), 0, "talking does not open the panel");
    assert.deepEqual(await items(), [], "the menu is gone");
    await page.evaluate("window.owner = false");
    await fab.click({ button: "right" });
    assert.deepEqual(await items(), ["Hide on this site"]);
    await page.mouse.click(20, 20);
    assert.deepEqual(await items(), [], "a press elsewhere closes the menu");

    // 4. A remark: beside the tab over clear space, never over what is read.
    await page.evaluate("window.fixture.say('A new remark')");
    assert.equal(await bubble.isVisible(), true);
    const [said, tab] = [(await bubble.boundingBox())!, (await fab.boundingBox())!];
    assert.ok(said.x >= 0 && said.x + said.width <= tab.x, "beside the tab, not on it");
    await page.evaluate("document.dispatchEvent(new Event('scroll'))");
    assert.equal(await bubble.isVisible(), false, "scrolling puts it away");
    await page.evaluate(() => {
      const card = document.createElement("p");
      card.id = "reading";
      card.style.cssText = "position:fixed;margin:0;left:0;right:0;top:340px;background:#eee";
      card.textContent = "The next action you are reading must remain visible. ".repeat(8);
      document.body.append(card);
    });
    await page.evaluate("window.fixture.say('Reading it, 3 things could be better')");
    assert.equal(await bubble.isVisible(), false, "no clear space, no remark");
    assert.equal(await fab.isVisible(), true, "the tab stays");
    await page.evaluate("document.getElementById('reading').remove()");
    await page.evaluate("window.fixture.say('A new remark')");
    await bubble.getByRole("button", { name: "A new remark" }).click();
    assert.equal(await number("opened"), 1, "a tap on the remark opens Loki");

    // 5. Put away (the panel is open) or drawn by the page (Loki's own top
    //    bar): nothing of ours is left on screen, no remark and no menu.
    const nothingLeft = async (why: string) => {
      assert.equal(await fab.isVisible(), false, why);
      assert.equal(await bubble.isVisible(), false, `${why}: no remark alone`);
      assert.deepEqual(await items(), [], `${why}: no menu alone`);
    };
    await page.evaluate("window.fixture.say('Another')");
    await page.evaluate("window.fixture.setShown(false)");
    await nothingLeft("put away");
    await page.evaluate("window.fixture.setShown(true)");
    await fab.click({ button: "right" });
    await page.evaluate(() => {
      const button = document.createElement("button");
      button.id = "hostlauncher";
      button.setAttribute("data-fc-place", "host");
      button.textContent = "L";
      document.body.append(button);
    });
    await fab.waitFor({ state: "hidden" });
    await nothingLeft("the page draws its own");
    assert.equal(await page.evaluate("window.fixture.isShown()"), true, "and that one counts");
    await page.evaluate("document.getElementById('hostlauncher').remove()");
    await fab.waitFor({ state: "visible" });

    assert.deepEqual(errors, [], "no page errors");
    console.log("✓ the owner's tab: dot, count, Talk in the menu, remarks over clear space");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
