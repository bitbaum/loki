/**
 * An element something else moved does not take the page down
 * (src/lib/dom-guard, owner's report on /projects, 2026-12-24). React in a
 * real browser: first without the guard, to show the failure is real, then
 * with it.
 *
 *   npx tsx scripts/test/dom-guard-browser.ts
 */
import assert from "node:assert/strict";
import { openStage, stageErrors } from "./lib/render-fixture";

const FAILURE = /removeChild|insertBefore/;

async function main() {
  const stage = await openStage({
    label: "dom-guard",
    // `at` counts refreshes: odd ones drop the word and add a row before "last".
    entry: `import{installDomGuard}from'./src/lib/dom-guard';
            window.told=[];
            window.guard=()=>installDomGuard((w)=>window.told.push(w));
            window.stage={list:({at})=><section>
              {at%2===0&&<div id="meta" hidden/>}
              <p id="line">{at%2===0?'Building now':null}{' refresh '+at}</p>
              <ul>{at%2===1&&<li>new</li>}<li id="last">last</li></ul>
            </section>};`,
  });
  if (!stage) return;
  const view = { width: 390, height: 844, theme: "dark" } as const;
  // What a page translator does to a line, and what an extension does to a node.
  const displace = {
    moved: `(()=>{const box=document.createElement('aside');document.body.append(box);box.append(document.querySelector('#meta'))})()`,
    translated: `(()=>{const t=document.querySelector('#line').firstChild;const f=document.createElement('font');f.textContent='Wird gebaut';t.replaceWith(f)})()`,
    wrapped: `(()=>{const li=document.querySelector('#last');const w=document.createElement('div');li.replaceWith(w);w.append(li)})()`,
  };
  try {
    await Promise.all(
      Object.entries(displace).map(async ([how, script]) => {
        const bare = await stage.page(view);
        await stage.mount(bare, "list", { at: 0 });
        await bare.locator("#line").waitFor();
        await bare.evaluate(script);
        await stage.mount(bare, "list", { at: 1 });
        await bare.locator("#line").waitFor({ state: "detached" });
        assert.match(stageErrors(bare).join(), FAILURE, `${how}: fails without the guard`);

        const page = await stage.page(view);
        await page.evaluate("window.guard()");
        await stage.mount(page, "list", { at: 0 });
        await page.locator("#line").waitFor();
        await page.evaluate(script);
        for (const at of [1, 2, 3]) {
          await stage.mount(page, "list", { at });
          await page.getByText(`refresh ${at}`).waitFor();
        }
        assert.deepEqual(stageErrors(page), [], `${how}: no error with the guard`);
        assert.equal(await page.locator("#meta").count(), 0, `${how}: nothing is left behind`);
        const rows = (await page.locator("ul").innerText()).split(/\s+/).filter(Boolean);
        assert.deepEqual(rows, ["new", "last"], `${how}: the new row is in its place`);
        const told = (await page.evaluate("window.told")) as string[];
        assert.equal(told.length, 1, `${how}: told once`);
        assert.doesNotMatch(told[0], /Building|gebaut/, "the log names elements, never their text");
      }),
    );

    // Calls that are simply wrong keep the browser's own errors.
    const page = await stage.page(view);
    await page.evaluate("window.guard()");
    const wrong = (call: string) =>
      page.evaluate(`(()=>{try{${call};return'none'}catch(e){return e.name}})()`);
    assert.equal(await wrong("document.body.removeChild(null)"), "TypeError");
    assert.equal(
      await wrong("document.body.removeChild(document.documentElement)"),
      "NotFoundError",
    );
    assert.deepEqual(await page.evaluate("window.told"), []);
    console.log("✓ dom-guard: a displaced element is removed or stepped over, and logged once");
  } finally {
    await stage.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
