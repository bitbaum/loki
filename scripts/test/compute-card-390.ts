/**
 * The Compute machine card at 390 px must keep its title, warning and memory
 * bar inside the screen.
 * Run: npx tsx scripts/test/compute-card-390.ts
 */
import assert from "node:assert/strict";
import { openStage } from "./lib/render-fixture";

const machine = {
  id: "local",
  name: "Dell Latitude 5420 (g-latitude5420)",
  kind: "Computer",
  online: true,
  takesWork: true,
  stateLine: "On",
  lastSeen: new Date().toISOString(),
  version: "0.8.109",
  size: null,
  tools: [],
  sessions: [],
  busy: null,
  queue: null,
  disk: "400 GB free of 500 GB",
  memory: "6 GB free of 16 GB",
  swap: null,
  diskUsed: 0.2,
  memoryUsed: 0.6,
  care: [{ text: "Memory is getting tight on this computer." }],
  about: {
    key: "local",
    look: "laptop",
    desktop: { version: "0.8.109", behind: false, latest: "0.8.109" },
  },
  computer: "machine-1",
};

async function main() {
  const stage = await openStage({
    label: "compute-card-390",
    entry: `
      import { MachineTile } from "./src/components/compute/machine/MachineTile";
      window.stage = { card: (props) => <MachineTile machine={props.machine} /> };
    `,
    modules: {
      "next/navigation": `export function useRouter(){ return { push(){} } }`,
    },
  });
  if (!stage) return;
  const page = await stage.page({ width: 390, height: 844, theme: "dark" });
  await stage.mount(page, "card", { machine });
  const overflow = await page.evaluate(() => {
    const card = document.querySelector(".ui-mtile");
    if (!card) return "missing card";
    const box = card.getBoundingClientRect();
    if (box.right > 390 + 1) return "card past the right edge";
    const bits = [...card.querySelectorAll("a, p, span")];
    const clipped = bits.find((el) => el.getBoundingClientRect().right > 390 + 1);
    return clipped ? `clipped: ${(clipped.textContent ?? "").slice(0, 40)}` : "";
  });
  assert.equal(overflow, "");
  await stage.close();
  console.log("compute-card-390: ok");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
