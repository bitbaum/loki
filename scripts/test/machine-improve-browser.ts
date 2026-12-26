/**
 * "How to make it better" on a computer's page, in a real browser at phone and
 * desktop width (R130). The readings are the owner's Latitude 5420's.
 *
 *   WALK_DIR=<folder> npx tsx scripts/test/machine-improve-browser.ts   # also keeps pictures
 */
import assert from "node:assert/strict";
import path from "node:path";
import { evigRequest } from "../../src/lib/machines/evig-request";
import { improveComputer } from "../../src/lib/machines/improve";
import type { ProgramUse, Strain } from "../../src/lib/machines/strain";
import { openStage } from "./lib/render-fixture";

const uses = (list: Array<[string, number]>): ProgramUse[] =>
  list.map(([name, mb]) => ({ name, mb }));
const strain: Strain = {
  since: "2026-12-12T18:00:00.000Z",
  hours: 160,
  shortHours: 61,
  cpuHours: 150,
  busyHours: 58,
  peakMb: 21153,
  now: uses([
    ["Brave", 6977],
    ["Claude Code", 1723],
    ["Node programs", 1630],
    ["A program with a rather long name of its own", 517],
  ]),
  most: uses([
    ["Brave", 7400],
    ["Node programs", 5200],
  ]),
};
const improve = improveComputer(
  {
    form: "laptop",
    memoryMb: 15377,
    battery: { health: 47 },
    memorySlots: [{ sizeMb: 0 }, { sizeMb: 16384, type: "DDR4", form: "SODIMM" }],
  },
  strain,
  { totalMb: 238_000, freeMb: 64_000 },
)!;
const evig = evigRequest({ maker: "Dell", model: "Latitude 5420" }, improve);

async function main() {
  const stage = await openStage({
    label: "machine-improve",
    entry: `import{MachineImprove}from'./src/components/compute/machine/MachineImprove';
            window.stage={improve:(m)=><main style={{padding:16}}><MachineImprove machine={m}/></main>};`,
  });
  if (!stage) return;
  try {
    for (const view of [
      { width: 390, height: 1000, theme: "dark" },
      { width: 900, height: 1000, theme: "light" },
    ] as const) {
      const page = await stage.page(view);
      const lastSeen = new Date().toISOString();
      await stage.mount(page, "improve", { lastSeen, about: { strain, improve, evig } });
      await page.getByText("Add memory. No need to replace it").waitFor();
      await page.getByText("One 32 GB module, DDR4-3200 SO-DIMM (260 pins)").waitFor();
      const ask = page.getByRole("link", { name: "Ask Evig for a price" });
      assert.equal(await ask.getAttribute("href"), evig);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(over <= 0, `${view.width}: nothing runs off the side (${over})`);
      if (process.env.WALK_DIR)
        await page.screenshot({
          path: path.join(process.env.WALK_DIR, `improve-${view.width}.png`),
          fullPage: true,
        });
    }
  } finally {
    await stage.close();
  }
  console.log("machine-improve-browser: ok");
}
void main();
