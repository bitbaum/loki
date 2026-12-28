/**
 * Compute, adding a machine by the code it shows: a wrong code says so and
 * keeps the field, a right one names the machine before the yes, "No" adds
 * nothing, and a link from the machine opens with the field ready, or with the
 * question itself when the machine filled its code in.
 *
 *   npx tsx scripts/test/compute-pair-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computePageNow } from "../../src/lib/compute/page-now";
import { workNow } from "../../src/lib/status/work-now";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const machines = {
  role: "client",
  loki: null,
  computer: null,
  servers: { connected: false },
  toolsOn: [],
  building: "",
  known: [],
  placement: [],
  nextStep: null,
  capacity: null,
  ciJobs: [],
  ciError: null,
  now: computePageNow({ work: workNow(null), ciJobs: [], ciRead: true, capacity: null }),
  restartWaiting: null,
  productLimits: [],
  readAt: "2026-12-24T08:00:00.000Z",
};

async function main() {
  const stage = await openStage({
    label: "compute-pair",
    entry: `import{AddMachineDrawer}from'./src/components/redesign/compute/AddMachineDrawer';
      window.stage={code:()=><AddMachineDrawer key={Math.random()} codeFirst machines={[]}
        servers={{connected:false}} onClose={()=>{}} onServersChange={()=>{}}/>};`,
    routes: { "/api/machines": machines },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1440-dark", width: 1440, height: 900, theme: "dark" },
    ] as const) {
      const page = await stage.page(view);
      const sent: unknown[] = [];
      await page.route("**/api/agent-tokens/pair", (route) => {
        const body = route.request().postDataJSON() as { code: string; yes: boolean };
        sent.push(body);
        if (!/^bcdf-2345$/i.test(body.code))
          return route.fulfill({ status: 404, json: { error: "Loki does not know this code." } });
        return route.fulfill({
          json: { ok: true, machineName: "g-latitude5420", askedAt: "x", added: body.yes },
        });
      });
      const shot = async (name: string) => {
        if (!WALK_DIR) return;
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `pair-${name}-${view.name}.png`) });
      };
      await stage.mount(page, "code");
      const field = page.getByLabel(/Does it show a code/);
      await field.waitFor({ timeout: 8000 });
      assert.equal(await field.evaluate((el) => el === document.activeElement), true, "ready");
      await field.fill("BCDF-9999");
      await page.getByRole("button", { name: "Next" }).click();
      await page.getByRole("alert").getByText("Loki does not know this code.").waitFor();
      assert.equal(await field.inputValue(), "BCDF-9999", "one typo is one fix away");
      await shot("typed");
      await field.fill("bcdf-2345");
      await field.press("Enter");
      await page.getByText("Add g-latitude5420?").waitFor();
      await shot("confirm");
      assert.deepEqual(await smallTapTargets(page, "[role=dialog] button"), []);
      await page.getByRole("button", { name: "No", exact: true }).click();
      assert.equal(await field.inputValue(), "");
      assert.ok(!sent.some((s) => (s as { yes: boolean }).yes), "nothing was added");
      await field.fill("BCDF-2345");
      await field.press("Enter");
      await page.getByRole("button", { name: "Yes, add it" }).click();
      await page.getByText("g-latitude5420 is being added.").waitFor();
      assert.deepEqual(sent.at(-1), { code: "BCDF-2345", yes: true });
      // A computer with a screen fills its code in: the question stands there at once.
      sent.length = 0;
      // (Set without a "hashchange", or the drawer still open from above takes the code.)
      await page.evaluate(() => window.history.replaceState(null, "", "#BCDF-2345"));
      await stage.mount(page, "code");
      await page.getByText("Add g-latitude5420?").waitFor();
      await page.getByText("The code: BCDF-2345").waitFor();
      assert.deepEqual(sent, [{ code: "BCDF-2345", yes: false }], "asked, not added");
      assert.equal(await page.evaluate(() => window.location.hash), "", "gone from the address");
      await shot("filled-in");
      // Kept while they signed in: the same question, with nothing in the address.
      sent.length = 0;
      await page.evaluate(() =>
        window.localStorage.setItem(
          "loki:pair-code",
          JSON.stringify({ code: "BCDF-2345", until: Date.now() + 60_000 }),
        ),
      );
      await stage.mount(page, "code");
      await page.getByText("The code: BCDF-2345").waitFor();
      assert.deepEqual(sent, [{ code: "BCDF-2345", yes: false }], "asked, not added");
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("compute-pair-browser: ok");
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
