/**
 * On a phone the last row of a list scrolls clear of the tab bar, with no empty
 * stretch under it (R117). The real frame, stylesheet and tab bar, with a long list.
 *
 *   npx tsx scripts/test/phone-last-row-browser.ts
 */
import assert from "node:assert/strict";
import { openStage, stageErrors } from "./lib/render-fixture";

/** Room between the last row and the bar: enough to breathe, never a gap. */
const MAX_EMPTY = 72;

async function main() {
  const stage = await openStage({
    label: "phone-last-row",
    entry: `import{createPortal}from'react-dom';
            import{MobileNav}from'./src/components/shell/MobileNav';
            import{List,ListRow}from'./src/components/ui/list-row';
            document.getElementById('content').style.display='none';
            const Frame=()=>createPortal(
              <div className="app-shell-frame flex min-h-screen bg-surface-page text-text-primary">
                <div className="app-main-column">
                  <main className="app-main" data-testid="scroller"><div className="app-page">
                    <List aria-label="Many">{Array.from({length:40},(_,i)=>
                      <ListRow key={i} href="/projects" title={"Row "+(i+1)} secondary="A line under it"/>)}</List>
                  </div></main>
                </div>
                <MobileNav/>
              </div>,document.body);
            window.stage={list:()=><Frame/>};`,
    routes: { "/api/v1/inbox?count=1": { total: 0 } },
    modules: {
      "next-auth/react": `export const useSession = () => ({ data: null, status: "authenticated" });
        export const signOut = () => Promise.resolve();
        export const SessionProvider = ({ children }) => children;`,
    },
  });
  if (!stage) return;
  try {
    for (const [width, height] of [
      [390, 844],
      [320, 740],
    ] as const) {
      const page = await stage.page({ width, height, theme: "dark" });
      await stage.mount(page, "list");
      const last = page.getByText("Row 40", { exact: true });
      await last.waitFor();
      await page.getByTestId("scroller").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const at = await page.evaluate(() => {
        const rows = document.querySelectorAll('[data-testid="scroller"] .ui-listrow');
        return {
          row: rows[rows.length - 1]!.getBoundingClientRect().bottom,
          bar: document.querySelector(".ui-mobile-nav")!.getBoundingClientRect().top,
          scrolled: document.querySelector('[data-testid="scroller"]')!.scrollTop,
        };
      });
      assert.ok(at.scrolled > 0, `${width}: the list is longer than the screen`);
      assert.ok(at.row <= at.bar, `${width}: the bar covers the last row (${at.row} > ${at.bar})`);
      assert.ok(
        at.bar - at.row <= MAX_EMPTY,
        `${width}: ${Math.round(at.bar - at.row)}px are empty under the last row`,
      );
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("phone-last-row-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
