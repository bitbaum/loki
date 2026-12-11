/**
 * The welcome before onboarding's first form, in a real browser with the
 * app's stylesheet (redesign PRD 6.1.1 "Found live" item 9, sheet
 * `v5-onboarding-welcome-*`; item R17.2).
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17.2 npx tsx scripts/test/onboarding-welcome-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { firstNameOf } from "../../src/components/auth/OnboardingWelcome";
import { openStage, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;

// The greeting uses a first name only when there is one to use.
assert.equal(firstNameOf("Maria Keller"), "Maria");
assert.equal(firstNameOf("  Maria  "), "Maria");
assert.equal(firstNameOf("maria@example.com"), null, "an address is not a name");
assert.equal(firstNameOf(""), null);
assert.equal(firstNameOf(null), null);

async function main() {
  const stage = await openStage({
    label: "onboarding-welcome",
    entry: `import{AuthShell}from'./src/components/auth/AuthShell';
            import{OnboardingWelcome}from'./src/components/auth/OnboardingWelcome';
            window.started=0;
            import{SignedOutCard}from'./src/components/auth/SignedOutCard';
            window.stage={welcome:(p)=><AuthShell><OnboardingWelcome name={p.name} onStart={()=>{window.started+=1}}/></AuthShell>,
                          signedOut:()=><AuthShell><SignedOutCard/></AuthShell>};`,
    modules: {
      "next-auth/react": `
        export const useSession = () => ({ data: { user: { name: "Maria Keller" } }, status: "authenticated" });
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
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" as const },
    ]) {
      const page = await stage.page(view);
      await stage.mount(page, "welcome", { name: "Maria Keller" });
      await page.getByRole("heading", { name: "Welcome to Loki, Maria" }).waitFor();
      const text = (await page.locator("main, body").first().innerText()).replace(/\s+/g, " ");
      assert.match(text, /Two quick things, then you can say what you want built\./);
      assert.match(text, /About a minute\. Nothing here is final\./);
      // It opens with a welcome: no form, no field, one button.
      assert.equal(await page.locator("input, textarea, select").count(), 0);
      const start = page.getByRole("button", { name: "Let's start" });
      assert.equal(await start.count(), 1);
      const box = await start.boundingBox();
      assert.ok(box && box.height >= 44, "the button is a finger's size");
      assert.ok(box && box.y + box.height <= view.height, `${view.name}: in the first view`);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll`,
      );
      await start.click();
      assert.equal(
        await page.evaluate(() => (window as unknown as { started: number }).started),
        1,
      );
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `onboarding-welcome-${view.name}.png`) });
      await page.close();
    }
    // Someone with no name to greet is still welcomed, by no made-up name.
    const page = await stage.page({ width: 390, height: 844, theme: "dark" });
    await stage.mount(page, "welcome", { name: "maria@example.com" });
    await page.getByRole("heading", { name: "Welcome to Loki", exact: true }).waitFor();

    // Where signing out ends (sheets `v5-signed-out-v2-*`): it says it
    // worked, with one filled way back in and a quiet link home.
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" as const },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" as const },
    ]) {
      const out = await stage.page(view);
      await stage.mount(out, "signedOut");
      await out.getByRole("heading", { name: "See you soon" }).waitFor();
      const said = (await out.locator("body").innerText()).replace(/\s+/g, " ");
      assert.match(said, /You're signed out of Loki on this device\./);
      assert.doesNotMatch(said, /agents keep working/i, "not said until a test shows it is true");
      const again = out.getByRole("link", { name: "Sign in again" });
      assert.equal(await again.getAttribute("href"), "/sign-in");
      const againBox = await again.boundingBox();
      assert.ok(
        againBox && againBox.height >= 44 && againBox.width >= 240,
        "a full button, not a text link",
      );
      assert.ok(againBox && againBox.y + againBox.height <= view.height);
      assert.equal(
        await out.getByRole("link", { name: "Back to the home page" }).getAttribute("href"),
        "/",
      );
      assert.equal(await out.locator("input, textarea").count(), 0, "no form on a goodbye page");
      assert.deepEqual(stageErrors(out), []);
      if (WALK_DIR)
        await out.screenshot({ path: path.join(WALK_DIR, `signed-out-${view.name}.png`) });
      await out.close();
    }
  } finally {
    await stage.close();
  }
  console.log("onboarding-welcome-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
