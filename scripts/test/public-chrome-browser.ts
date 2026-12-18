/**
 * The public header's links, the footer and the phone menu in a real browser
 * with the app's stylesheet (redesign PRD 4.1, 4.3 point 5; sheets
 * v5-public-footer-desktop, v5-public-menu-v2-phone): the phone menu reaches
 * every place the computer's header and footer do.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17 npx tsx scripts/test/public-chrome-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { PUBLIC_GROUPS, PUBLIC_HEADER, publicChromeLinks } from "../../src/config/public-chrome";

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
    label: "public-chrome",
    entry: `import{PublicNav,PublicNavTrigger}from'./src/components/public/PublicNav';
            import{PublicFooter}from'./src/components/public/PublicFooter';
            import{MessagesProvider}from'./src/components/i18n/Messages';
            window.stage={site:(p)=><MessagesProvider language={p.language??"en"}><div className="ui-public-surface">
              <nav className="ui-public-nav" aria-label="Site"><div className="ui-public-nav-brand-row"><PublicNav/></div>
              <div className="flex min-w-0 items-center gap-2"><PublicNavTrigger signedIn={p.signedIn}/></div></nav>
              <div className="min-h-40"/><PublicFooter/></div></MessagesProvider>};`,
    routes: {},
    modules: {
      "next-auth/react": `export const useSession = () => ({ status: "unauthenticated", data: null });`,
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
      const header = (await page.locator(".ui-public-nav a").evaluateAll(HREFS)) as string[];
      assert.deepEqual(
        header,
        PUBLIC_HEADER.map((l) => l.href),
        "the header's five places, in order",
      );
      assert.equal(
        await page.locator(".ui-public-nav-toggle").isVisible(),
        false,
        "no menu button on a computer",
      );
      // The footer: the mark and the mission, then the three groups in the config's order.
      assert.match(
        (await footer.locator(".ui-public-footer-brand").innerText()).replace(/\s+/g, " "),
        /Loki Make everything you can imagine, with someone on your side\./,
      );
      const headings = await footer.locator(".ui-public-footer-heading").allInnerTexts();
      assert.deepEqual(headings, ["Product", "Start", "Company"]);
      for (const [i, group] of PUBLIC_GROUPS.entries()) {
        const column = footer.locator(".ui-public-footer-grid > div").nth(i);
        assert.deepEqual(
          await column.locator("a").allInnerTexts(),
          group.links.map((l) => l.label),
          group.heading,
        );
      }
      // Three columns side by side, beside the brand.
      const columns = await footer
        .locator(".ui-public-footer-grid > div")
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      assert.ok(Math.max(...columns) - Math.min(...columns) < 2, "the three groups are one row");
      // The sibling sites leave in a new tab.
      for (const a of await footer.locator(".ui-public-footer-elsewhere a").all()) {
        assert.equal(await a.getAttribute("target"), "_blank");
        assert.match((await a.getAttribute("rel")) ?? "", /noopener/);
      }
      const inFooter = (await footer
        .locator(".ui-public-footer-grid a, .ui-public-footer-elsewhere a")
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
        (await page.locator(".ui-public-nav > div a").count()) === 0 ||
          !(await page.locator(".ui-public-nav-link").first().isVisible()),
        true,
        "no header links on a phone",
      );
      await page.locator(".ui-public-nav-toggle").click();
      const menu = page.getByRole("dialog");
      await menu.waitFor();
      const places = (await menu
        .locator(".ui-public-drawer-item, .ui-public-drawer-link")
        .evaluateAll(HREFS)) as string[];
      assert.deepEqual(
        [...places].sort(),
        [...desktopPlaces].sort(),
        `${view.name}: the phone menu reaches every place a computer does`,
      );
      if (!view.language) {
        // The sheet's order: the five places, the two actions, then Product, Start, Company.
        assert.deepEqual(
          await menu.locator(".ui-public-drawer-item").allInnerTexts(),
          PUBLIC_HEADER.map((l) => l.label),
        );
        assert.deepEqual(await menu.locator(".ui-public-drawer-actions a").allInnerTexts(), [
          "Join the waitlist",
          "Sign in",
        ]);
        assert.deepEqual(
          (await menu.locator(".ui-public-drawer-section-label").allInnerTexts()).map((s) =>
            s.toLowerCase(),
          ),
          ["product", "start", "company", "elsewhere"],
        );
      } else {
        // About 40% longer: every name wraps and none is cut.
        const cut = await menu
          .locator(".ui-public-drawer-link, .ui-public-drawer-item-label")
          .evaluateAll((els) =>
            els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
          );
        assert.deepEqual(cut, [], "nothing in the menu is cut off in the long-text language");
      }
      for (const control of await menu.locator("a, button").all()) {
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
      assert.equal(await page.getByRole("dialog").count(), 0);
      // The footer on a phone: the same three groups, stacked under the brand.
      const footer = page.locator("footer");
      assert.deepEqual(
        ((await footer.locator(".ui-public-footer-grid a").evaluateAll(HREFS)) as string[]).sort(),
        PUBLIC_GROUPS.flatMap((g) => g.links.map((l) => l.href)).sort(),
      );
      await shot(footer, `footer-${view.name}.png`);
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }

    // Signed in: one action, into Loki.
    const page = await stage.page({ width: 390, height: 844, theme: "dark" });
    await stage.mount(page, "site", { signedIn: true });
    await page.locator(".ui-public-nav-toggle").click();
    assert.deepEqual(
      await page.getByRole("dialog").locator(".ui-public-drawer-actions a").allInnerTexts(),
      ["Open Loki"],
    );
    await page.close();
  } finally {
    await stage.close();
  }
  console.log("public-chrome-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
