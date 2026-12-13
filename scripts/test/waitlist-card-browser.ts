/**
 * The waitlist card in a real browser with the app's stylesheet (redesign
 * PRD 6.1.1, item R17.2): what it says to a newcomer and to someone whose
 * sign-in found no account, one filled button, and no scrolling on a phone.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17.2 npx tsx scripts/test/waitlist-card-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { openStage, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "waitlist-card",
    entry: `import{AuthShell}from'./src/components/auth/AuthShell';
            import{WaitlistForm}from'./src/components/waitlist/WaitlistForm';
            window.stage={card:(p)=><AuthShell><WaitlistForm locale="en" from={p.from??null}/></AuthShell>};`,
    modules: {
      // A signed-out visitor: the card is drawn with no session.
      "next-auth/react": `
        export const useSession = () => ({ data: null, status: "unauthenticated" });
        export const signIn = () => Promise.resolve();
        export const signOut = () => Promise.resolve();
        export const SessionProvider = ({ children }) => children;`,
    },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" as const },
      { name: "390-light", width: 390, height: 844, theme: "light" as const },
      { name: "360-dark", width: 360, height: 800, theme: "dark" as const },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" as const },
    ]) {
      for (const from of [null, "sign-in"] as const) {
        const page = await stage.page(view);
        await stage.mount(page, "card", { from });
        await page.getByRole("heading", { name: "Sign-up is paused" }).waitFor();
        const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        if (from === "sign-in") {
          // It answers what just happened, then offers the way in.
          assert.match(
            text,
            /That sign-in has no Loki account yet\. Loki isn't taking new accounts/,
          );
        } else {
          assert.match(
            text,
            /Loki isn't taking new accounts for a little while\. Leave your email/,
          );
          assert.doesNotMatch(text, /That sign-in has no/);
        }
        // One filled button, and the way back for someone who has an account.
        assert.equal(await page.getByRole("button", { name: "Join the waitlist" }).count(), 1);
        assert.ok((await page.getByRole("link", { name: "Sign in" }).count()) >= 1);
        // No product-internal words on a signed-out screen.
        assert.doesNotMatch(text, /account service|engine|provider/i);
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        assert.ok(sideways <= 0, `${view.name}: no sideways scroll`);
        // On a phone the whole card, down to its button, is in the first view.
        const button = await page.getByRole("button", { name: "Join the waitlist" }).boundingBox();
        assert.ok(button, "the button is drawn");
        if (view.width <= 390)
          assert.ok(
            button!.y + button!.height <= view.height,
            `${view.name}/${from}: the button is in the first view (its foot is at ${Math.round(button!.y + button!.height)} of ${view.height})`,
          );
        assert.ok(button!.height >= 44, "and it is a finger's size");
        assert.deepEqual(stageErrors(page), []);
        if (WALK_DIR)
          await page.screenshot({
            path: path.join(WALK_DIR, `waitlist-${from ?? "new"}-${view.name}.png`),
          });
        await page.close();
      }
    }

    // The public footer, on every signed-out page: "Report a problem" opens
    // the report sheet where the page has it (redesign PRD 6.1.1), and is a
    // plain link to Get help where it does not.
    const page = await stage.page({ width: 1280, height: 800, theme: "dark" });
    await stage.mount(page, "card", { from: null });
    const report = page.getByRole("link", { name: "Report a problem" });
    await report.waitFor();
    assert.equal(
      await report.getAttribute("href"),
      "/support",
      "a link that works without the sheet",
    );
    // As a string: a function written here would carry a helper of the test
    // runner that the page does not have.
    await page.evaluate(
      "window.opened = 0; window.Loki = { ready: true, open: function () { window.opened += 1; } };",
    );
    await report.click();
    assert.equal(
      await page.evaluate(() => (window as unknown as { opened: number }).opened),
      1,
      "with the sheet on the page, it opens the sheet",
    );
    assert.equal(new URL(page.url()).pathname, "/", "and does not leave the page");
    await page.close();
  } finally {
    await stage.close();
  }
  console.log("waitlist-card-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
