/**
 * Onboarding's one question, in a real browser with the app's stylesheet
 * (redesign PRD R17.2): a website is one tap away from being written, and the
 * other two ways are there without competing with it.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17.2 npx tsx scripts/test/first-want-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { firstSiteHref, firstWordsHref } from "../../src/lib/first-words";
import { openStage, stageErrors } from "./lib/render-fixture";

// A website goes to the page that writes it, anything else to the project form.
assert.equal(firstSiteHref(" A bar & café "), "/sites/new?words=A%20bar%20%26%20caf%C3%A9");
assert.match(firstWordsHref("an app"), /^\/control\/new-from-scratch\?brief=an%20app$/);

const WALK_DIR = process.env.WALK_DIR;
type Told = { told: string[] };

async function main() {
  const stage = await openStage({
    label: "first-want",
    entry: `import{AuthShell}from'./src/components/auth/AuthShell';
            import{FirstWant}from'./src/components/onboarding/FirstWant';
            window.told=[];
            window.stage={want:(p)=><AuthShell><FirstWant initial={p.initial??""} saving={false} error=""
              onWebsite={(w)=>window.told.push("website:"+w)} onOther={(w)=>window.told.push("other:"+w)}
              onHaveCode={()=>window.told.push("code")}/></AuthShell>};`,
    modules: {
      "next-auth/react": `
        export const useSession = () => ({ data: { user: { name: "Maria" } }, status: "authenticated" });
        export const signIn = () => Promise.resolve();
        export const signOut = () => Promise.resolve();
        export const SessionProvider = ({ children }) => children;`,
    },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "360-dark", width: 360, height: 800, theme: "dark" as const },
      { name: "390-light", width: 390, height: 844, theme: "light" as const },
      { name: "1440-dark", width: 1440, height: 900, theme: "dark" as const },
    ]) {
      const page = await stage.page(view);
      const told = () => page.evaluate(() => (window as unknown as Told).told);
      await stage.mount(page, "want");
      await page.getByRole("heading", { name: "What do you want built?" }).waitFor();
      const build = page.getByRole("button", { name: "Build my website" });
      const box = await build.boundingBox();
      assert.ok(box && box.height >= 44 && box.y + box.height <= view.height, view.name);
      // Nothing said: it says what is missing, and goes nowhere.
      await build.click();
      await page.getByText("Say a little more first").waitFor();
      assert.deepEqual(await told(), []);
      // Said: the words go along, whichever way is taken.
      await page.locator("#onboarding-want").fill("A website for my bakery");
      await build.click();
      await page.getByRole("button", { name: "It is something else" }).click();
      await page.getByRole("button", { name: "I already have code or a website" }).click();
      assert.deepEqual(await told(), [
        "website:A website for my bakery",
        "other:A website for my bakery",
        "code",
      ]);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll`,
      );
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `first-want-${view.name}.png`) });
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("first-want-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
