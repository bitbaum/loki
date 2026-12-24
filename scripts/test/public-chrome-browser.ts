/**
 * The public header's links, the footer and the phone menu in a real browser
 * with the app's stylesheet (redesign PRD 4.1, 4.3 point 5; sheets
 * v5-public-footer-desktop, v5-public-menu-v2-phone): the phone menu reaches
 * every place the computer's header and footer do. The chrome is
 * @bitbaum/sitekit's (SiteMasthead with menuStyle "links", SiteFooter); this
 * checks what Loki hands it and what a visitor gets.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17 npx tsx scripts/test/public-chrome-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import {
  PUBLIC_ELSEWHERE,
  PUBLIC_GROUPS,
  PUBLIC_HEADER,
  publicChromeLinks,
} from "../../src/config/public-chrome";

const WALK_DIR = process.env.WALK_DIR;
const shot = async (
  target: { screenshot: (o: { path: string }) => Promise<unknown> },
  name: string,
) => {
  if (!WALK_DIR) return;
  fs.mkdirSync(WALK_DIR, { recursive: true });
  await target.screenshot({ path: path.join(WALK_DIR, name) });
};
const HREFS = (els: Element[]) => els.map((a) => a.getAttribute("href"));

async function main() {
  const stage = await openStage({
    moves: true,
    label: "public-chrome",
    entry: `import{PublicMasthead}from'./src/components/public/PublicMasthead';
            import{PublicActions}from'./src/components/public/PublicActions';
            import{PublicFooter}from'./src/components/public/PublicFooter';
            import{PublicReportLinks}from'./src/components/public/PublicReportLinks';
            import{MessagesProvider}from'./src/components/i18n/Messages';
            import{startAction}from'./src/lib/public-story';
            window.stage={site:(p)=><MessagesProvider language={p.language??"en"}><div className="ui-public-surface">
              <PublicMasthead showNav={!p.share} showMenu actions={<PublicActions signedIn={Boolean(p.signedIn)} start={startAction(false)}/>}/>
              <PublicReportLinks/><div id="content" className="min-h-40"/><PublicFooter/></div></MessagesProvider>};`,
    routes: {},
    modules: {
      "next-auth/react": `export const useSession = () => ({ status: "unauthenticated", data: null });
        export const signOut = () => Promise.resolve();`,
      "@/hooks/use-inside-fleet-runner": "export const useInsideFleetRunner = () => false;",
    },
  });
  if (!stage) return;
  try {
    const every = publicChromeLinks().map((l) => l.href);

    // ── A computer: five links in the header, the rest in the footer ────────
    const desktopViews: Array<StageView & { name: string }> = [
      { name: "1280-dark", width: 1280, height: 900, theme: "dark" },
      { name: "1280-light", width: 1280, height: 900, theme: "light" },
    ];
    let desktopPlaces: string[] = [];
    for (const view of desktopViews) {
      const page = await stage.page(view);
      await stage.mount(page, "site", {});
      const footer = page.locator("footer");
      await footer.waitFor();
      const header = (await page.locator(".sk-desktop-nav a").evaluateAll(HREFS)) as string[];
      assert.deepEqual(
        header,
        PUBLIC_HEADER.map((l) => l.href),
        "the header's five places, in order",
      );
      assert.equal(
        await page.locator(".sk-grouped-menu summary").isVisible(),
        false,
        "no menu button on a computer",
      );
      // Sign in and the one action, beside the theme.
      assert.deepEqual(await page.locator(".sk-account-actions a:visible").allInnerTexts(), [
        "Sign in",
        "Join the waitlist",
      ]);
      // "Report a problem" leads to Support and carries the report sheet's hook.
      assert.equal(await footer.locator("a[data-loki-report]").getAttribute("href"), "/support");
      // The footer: the name and the mission, then the three groups in the config's order.
      assert.match(
        (await footer.locator(".sk-footer-top > div").first().innerText()).replace(/\s+/g, " "),
        /Loki Make everything you can imagine, with someone on your side\./,
      );
      // The mark, not only the name, and the one copyright line.
      assert.equal(await footer.locator(".sk-footer-brand svg").count(), 1);
      assert.match(
        await footer.locator(".sk-footer-bottom > span").first().innerText(),
        /^© \d{4} Loki, run by Cato$/,
      );
      const headings = await footer.locator(".sk-footer-group h2").allInnerTexts();
      assert.deepEqual(headings, ["Product", "Start", "Company"]);
      for (const [i, group] of PUBLIC_GROUPS.entries()) {
        const column = footer.locator(".sk-footer-group").nth(i);
        assert.deepEqual(
          await column.locator("a").allInnerTexts(),
          group.links.map((l) => l.label),
          group.heading,
        );
      }
      // Three columns side by side, beside the brand.
      const columns = await footer
        .locator(".sk-footer-group")
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      assert.ok(Math.max(...columns) - Math.min(...columns) < 2, "the three groups are one row");
      // The sibling sites leave in a new tab.
      for (const a of await footer.locator(".ui-public-footer-elsewhere a").all()) {
        assert.equal(await a.getAttribute("target"), "_blank");
        assert.match((await a.getAttribute("rel")) ?? "", /noopener/);
      }
      const inFooter = (await footer
        .locator(".sk-footer-groups a, .ui-public-footer-elsewhere a")
        .evaluateAll(HREFS)) as string[];
      desktopPlaces = [...header, ...inFooter];
      assert.deepEqual(
        [...desktopPlaces].sort(),
        [...every].sort(),
        "a computer reaches every place of the list",
      );
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
      );
      await shot(page, `header-${view.name}.png`);
      await shot(footer, `footer-${view.name}.png`);
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }

    // ── A phone: the menu reaches the same places, grouped the same way ─────
    const phoneViews: Array<StageView & { name: string; language?: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "360-long", width: 360, height: 800, theme: "dark", language: "en-XA" },
    ];
    for (const view of phoneViews) {
      const page = await stage.page(view);
      await stage.mount(page, "site", { language: view.language });
      assert.equal(
        await page.locator(".sk-desktop-nav").isVisible(),
        false,
        "no header links on a phone",
      );
      await shot(page, `menu-closed-${view.name}.png`);
      const button = page.locator(".sk-grouped-menu > summary");
      const closedLabel = await button.innerText();
      await button.click();
      const menu = page.locator(".sk-grouped-panel");
      await menu.waitFor();
      await page.waitForTimeout(300); // the sheet's 180ms slide in
      await shot(page, `menu-open-${view.name}.png`);
      // The button says what it does now: ✕ Close.
      assert.notEqual(
        await button.innerText(),
        closedLabel,
        `${view.name}: the button turns to Close`,
      );
      if (!view.language) assert.match(await button.innerText(), /Close/);
      // A full-screen sheet under the bar: the page does not show through.
      const sheet = (await menu.boundingBox())!;
      assert.ok(
        sheet.y + sheet.height >= view.height - 1 && sheet.width >= view.width - 1,
        `${view.name}: the menu covers the screen under the bar`,
      );
      const places = (await menu.locator(".sk-nav-group a").evaluateAll(HREFS)) as string[];
      assert.deepEqual(
        [...places].sort(),
        [...desktopPlaces].sort(),
        `${view.name}: the phone menu reaches every place a computer does`,
      );
      // Sign in and the one action are in the menu, the main one first.
      const actions = menu.locator(".sk-grouped-actions a");
      const shown: Array<[number, string]> = [];
      for (const a of await actions.all())
        if (await a.isVisible()) shown.push([(await a.boundingBox())!.y, await a.innerText()]);
      if (!view.language) {
        assert.deepEqual(
          shown.sort((x, y) => x[0] - y[0]).map(([, text]) => text),
          ["Join the waitlist", "Sign in"],
          `${view.name}: the menu's actions`,
        );
        // The sheet's order: the five places, large and first, each with its
        // chevron, the actions, then Product, Start, Company and Elsewhere.
        assert.deepEqual(
          await menu.locator(".sk-nav-group--primary .sk-nav-link-label").allInnerTexts(),
          PUBLIC_HEADER.map((l) => l.label),
        );
        assert.equal(
          await menu.locator(".sk-nav-group--primary .sk-nav-chevron").count(),
          PUBLIC_HEADER.length,
        );
        const top = async (selector: string) =>
          (await menu.locator(selector).first().boundingBox())!.y;
        assert.ok(
          (await top(".sk-nav-group--primary")) < (await top(".sk-grouped-actions")) &&
            (await top(".sk-grouped-actions")) < (await top(".sk-nav-groups")),
          `${view.name}: places, then actions, then the groups`,
        );
        // The main action is filled, as in the old phone menu.
        const fill = await menu
          .locator(".sk-grouped-actions a.ui-public-cta")
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        assert.notEqual(fill, "rgba(0, 0, 0, 0)", `${view.name}: the main action is filled`);
        // The theme control says what it is.
        assert.match(await menu.locator(".ui-public-actions-appearance").innerText(), /Appearance/);
        assert.deepEqual(
          (await menu.locator(".sk-nav-groups h2").allInnerTexts()).map((s) => s.toLowerCase()),
          ["product", "start", "company", "elsewhere"],
        );
      } else {
        assert.equal(shown.length, 2, `${view.name}: the menu's actions`);
        // About 40% longer: every name wraps and none is cut.
        const cut = await menu
          .locator(".sk-nav-group a")
          .evaluateAll((els) =>
            els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
          );
        assert.deepEqual(cut, [], "nothing in the menu is cut off in the long-text language");
      }
      // The sibling sites leave in a new tab from the menu too.
      for (const href of PUBLIC_ELSEWHERE.map((l) => l.href))
        assert.equal(
          await menu.locator(`a[href="${href}"]`).getAttribute("target"),
          "_blank",
          `${view.name}: ${href} opens in a new tab`,
        );
      // "Report a problem" leads to Support and carries the report sheet's hook.
      assert.equal(await menu.locator("a[data-loki-report]").getAttribute("href"), "/support");
      // Keyboard and screen-reader users stay in the open menu.
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press("Tab");
        assert.equal(
          await page.evaluate(() => Boolean(document.activeElement?.closest(".sk-grouped-menu"))),
          true,
          `${view.name}: Tab ${i + 1} stays in the menu`,
        );
      }
      // Appearance is in the menu too: on a phone it has no other place.
      assert.equal(await menu.locator(".ui-public-actions-appearance button").isVisible(), true);
      for (const control of await menu.locator("a, button").all()) {
        if (!(await control.isVisible())) continue;
        const box = await control.boundingBox();
        assert.ok(
          box && box.height >= 44,
          `${view.name}: "${await control.innerText()}" is under 44 px high`,
        );
      }
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      await shot(page, `menu-${view.name}.png`);
      // Escape closes it and gives the page back.
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("details.sk-grouped-menu[open]").count(), 0);
      // The footer on a phone: the same three groups, stacked under the brand.
      const footer = page.locator("footer");
      assert.deepEqual(
        ((await footer.locator(".sk-footer-groups a").evaluateAll(HREFS)) as string[]).sort(),
        PUBLIC_GROUPS.flatMap((g) => g.links.map((l) => l.href)).sort(),
      );
      await shot(footer, `footer-${view.name}.png`);
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }

    // Signed in: one action, into Loki.
    const page = await stage.page({ width: 390, height: 844, theme: "dark" });
    await stage.mount(page, "site", { signedIn: true });
    await page.locator(".sk-grouped-menu summary").click();
    const inMenu: string[] = [];
    for (const a of await page.locator(".sk-grouped-actions a").all())
      if (await a.isVisible()) inMenu.push(await a.innerText());
    assert.deepEqual(inMenu, ["Open Loki"]);
    await page.close();

    // A share page: no places in the bar on a computer, the menu on a phone,
    // and Sign in in it.
    const wide = await stage.page({ width: 1280, height: 900, theme: "light" });
    await stage.mount(wide, "site", { share: true });
    await wide.locator("footer").waitFor();
    assert.equal(await wide.locator(".sk-desktop-nav").count(), 0);
    assert.equal(await wide.locator(".sk-grouped-menu summary").isVisible(), false);
    await wide.close();
    const phone = await stage.page({ width: 390, height: 844, theme: "light" });
    await stage.mount(phone, "site", { share: true });
    await phone.locator(".sk-grouped-menu summary").click();
    await phone.locator(".sk-grouped-panel").waitFor();
    assert.equal(
      await phone
        .locator(".sk-grouped-actions a.ui-public-actions-sheet", { hasText: "Sign in" })
        .isVisible(),
      true,
      "a share page's menu holds Sign in",
    );
    await phone.close();
  } finally {
    await stage.close();
  }
  console.log("public-chrome-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
