/**
 * The phone's bottom bar and More sheet in the two test languages (redesign
 * PRD 2.10, item R3.1; the walk of R18): English made about 40% longer, and
 * English on a mirrored page. Nothing may be cut off, pushed off the side or
 * left unmirrored.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R3.1 npx tsx scripts/test/languages-shell-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const SESSION = `
  export const useSession = () => ({ data: { user: { name: "Fixture Owner", email: "owner@fixture.invalid" } }, status: "authenticated" });
  export const signOut = () => Promise.resolve();`;

/** Elements whose text is wider than their box: what a reader sees as "…" or a clipped word. */
const CUT = `(() => [...document.querySelectorAll(".ui-mobile-nav *, .ui-mobile-nav-sheet *")]
  .filter((el) => el.children.length === 0 && el.textContent.trim() && el.scrollWidth > el.clientWidth + 1)
  .map((el) => el.textContent.trim()))()`;

async function main() {
  const stage = await openStage({
    label: "languages-shell",
    entry: `import{MobileNav}from'./src/components/shell/MobileNav';
            import{MessagesProvider}from'./src/components/i18n/Messages';
            window.stage={bar:(p)=><MessagesProvider language={p.language}><div className="min-h-screen"/><MobileNav/></MessagesProvider>};`,
    routes: {
      "/api/v1/status": {
        status: { machines: [], readAt: new Date().toISOString(), viewer: "owner" },
      },
    },
    modules: {
      "next-auth/react": SESSION,
      "@/hooks/use-private-zone":
        "export const usePrivateZone = () => ({ configured: true, unlocked: false, lock() {}, refresh() {} });",
      "@/components/feedback/FeedbackNavCount": "export const FeedbackNavCount = () => null;",
      "@/components/inbox/InboxNavCount":
        "export const InboxTabCount = () => null; export const InboxNavCount = () => null;",
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string; language: string }> = [
      { name: "en-360", language: "en", width: 360, height: 800, theme: "dark" },
      { name: "long-360", language: "en-XA", width: 360, height: 800, theme: "dark" },
      { name: "long-390", language: "en-XA", width: 390, height: 844, theme: "light" },
      {
        name: "mirrored-390",
        language: "en-XB",
        width: 390,
        height: 844,
        theme: "dark",
        dir: "rtl",
      },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "bar", { language: view.language });
      const bar = page.locator(".ui-mobile-nav");
      await bar.waitFor();
      const labels = (await bar.locator("a span, button span").allInnerTexts()).filter(Boolean);
      if (view.language === "en-XA") {
        // The words came from the catalogue: every one is the stretched form.
        for (const label of labels)
          assert.match(label, /[áéíöüçñý]/, `"${label}" is read from the catalogue`);
      } else assert.ok(labels.includes("More"));
      // The bar: every tab inside it, none on top of another, nothing cut.
      const tabs = await bar.locator("a, button").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, height: r.height };
        }),
      );
      const ordered = [...tabs].sort((a, b) => a.left - b.left);
      ordered.forEach((tab, i) => {
        assert.ok(
          tab.left >= -0.5 && tab.right <= view.width + 0.5,
          `${view.name}: a tab is off the side`,
        );
        assert.ok(tab.height >= 44, `${view.name}: a tab is under 44 px high`);
        if (i > 0)
          assert.ok(tab.left >= ordered[i - 1]!.right - 0.5, `${view.name}: two tabs overlap`);
      });
      assert.deepEqual(await page.evaluate(CUT), [], `${view.name}: nothing in the bar is cut off`);
      if (view.dir === "rtl") {
        // Mirrored: the first place is at the right edge, "More" at the left.
        const first = await bar.locator("a").first().boundingBox();
        const more = await bar.locator("button").boundingBox();
        assert.ok(first!.x > more!.x, "the bar runs from the right on a right-to-left page");
      }
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await bar.screenshot({ path: path.join(WALK_DIR, `bar-${view.name}.png`) });
      }
      // The More sheet.
      await bar.locator("button").click();
      const sheet = page.locator(".ui-mobile-nav-sheet");
      await sheet.waitFor();
      await page.waitForTimeout(350);
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: the sheet does not scroll sideways`,
      );
      assert.deepEqual(
        await page.evaluate(CUT),
        [],
        `${view.name}: nothing in the More sheet is cut off`,
      );
      if (view.dir === "rtl") {
        // A row's name sits beside its icon, at the right: text that says
        // "left" stays at the left edge of a mirrored page, far from it.
        const row = sheet.locator(".ui-mobile-nav-row").first();
        const [icon, name] = await Promise.all([
          row.locator("svg").first().boundingBox(),
          row.locator(".ui-mobile-nav-row-name").evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const r = range.getBoundingClientRect();
            return { left: r.left, right: r.right };
          }),
        ]);
        assert.ok(icon!.x - name.right < 24, "mirrored: a row's name is beside its icon");
      }
      if (WALK_DIR) await page.screenshot({ path: path.join(WALK_DIR, `more-${view.name}.png`) });
      if (view.language === "en") {
        // Help opens Help, as on a computer: the guides and "Report a problem".
        // It went to the Support page on a phone (G, 11 Dec 2026).
        const help = sheet.getByRole("button", { name: "Help and report a problem" });
        assert.equal(
          await sheet.getByRole("link", { name: "Help and report a problem" }).count(),
          0,
        );
        await help.click();
        const panel = page.getByRole("dialog");
        await panel.getByPlaceholder("Search the docs").waitFor();
        await panel.getByRole("button", { name: "Report a problem" }).waitFor();
        assert.equal(new URL(page.url()).pathname, "/", "and the page was not left");
      }
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("languages-shell-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
