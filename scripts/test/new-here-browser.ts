/**
 * "New project" on a person's own computer, in a real browser with the app's
 * stylesheet: each thing that can be missing is said, it goes on by itself,
 * and pressing sends the words to the computer that is named.
 */
import assert from "node:assert/strict";
import path from "node:path";
import { openStage, stageErrors } from "./lib/render-fixture";

const WORDS = "A tool that sorts my invoices by month";
const WALK_DIR = process.env.WALK_DIR;
const laptop = { id: "m1", name: "kitchen-laptop", online: true, current: true, tool: "codex" };

async function main() {
  const stage = await openStage({
    label: "new-here",
    entry: `import{StartHere}from'./src/components/projects/StartHere';
            window.stageQuery=${JSON.stringify(`brief=${encodeURIComponent(WORDS)}`)};
            window.stage={start:()=><StartHere/>};`,
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" as const },
      { name: "1440-light", width: 1440, height: 900, theme: "light" as const },
    ]) {
      const page = await stage.page(view);
      let computers: object[] = [];
      let sent: unknown = null;
      let answer: object = { project: "p1" };
      await page.route("**/api/projects/on-computer", async (route) => {
        if (route.request().method() === "GET") return route.fulfill({ json: { computers } });
        sent = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: answer });
      });
      const shot = async (name: string) => {
        const wide = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        assert.ok(wide <= 0, `${view.name} ${name}: ${wide}px too wide`);
        if (WALK_DIR)
          await page.screenshot({ path: path.join(WALK_DIR, `new-here-${name}-${view.name}.png`) });
      };
      await stage.mount(page, "start");
      await page.getByText("This needs a computer of yours").waitFor();
      await shot("none");
      // Each step arrives by itself: the page asks again every few seconds.
      const go = page.getByRole("button", { name: "Build it" });
      if (view.width === 390) {
        computers = [{ ...laptop, tool: null }];
        await page.getByText("kitchen-laptop has no AI tool signed in yet").waitFor();
        await shot("no-tool");
        assert.equal(await go.count(), 0);
      }
      computers = [laptop];
      await go.waitFor();
      await page.getByText("On kitchen-laptop, in the folder Loki/tool-sorts-invoices.").waitFor();
      await shot("ready");
      answer = { project: "p1", error: "It did not start." };
      await go.click();
      await page.getByRole("alert").getByRole("link", { name: "Open the project" }).waitFor();
      answer = { project: "p1" };
      await go.click();
      await page.getByRole("alert").waitFor({ state: "detached" });
      assert.deepEqual(sent, {
        name: "tool sorts invoices",
        words: WORDS,
        computer: "m1",
      });
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("new-here-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
