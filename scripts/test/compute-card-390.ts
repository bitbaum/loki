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
  version: "0.8.110",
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
    desktop: { version: "0.8.110", behind: false, latest: "0.8.110" },
  },
  computer: "machine-1",
  screen: { graphical: true, portal: true },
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
  for (const width of [390, 1920] as const) {
    const page = await stage.page({ width, height: width === 390 ? 844 : 1080, theme: "dark" });
    await stage.mount(page, "card", { machine });
    {
      assert.equal(
        await page.getByRole("link", { name: "Open terminal" }).getAttribute("href"),
        "/terminal?source=machine&machine=machine-1&tab=loki-home",
      );
      const label = "View screen";
      const button = page.getByRole("link", { name: label });
      assert.equal(await button.getAttribute("href"), "/compute/machines/machine-1/control");
      await button.waitFor();
      const box = await button.boundingBox();
      assert.ok(box, `${label} has no box at ${width}`);
      const hit = await page.evaluate(
        ([x, y]) => {
          const el = document.elementFromPoint(x, y);
          return el?.closest("button, a")?.textContent?.trim() ?? "";
        },
        [box.x + box.width / 2, box.y + box.height / 2] as const,
      );
      assert.equal(hit, label, `${label} is covered at ${width}: ${hit}`);
    }
    await stage.mount(page, "card", {
      machine: {
        ...machine,
        name: "Dell-2",
        version: "0.8.98",
        screen: undefined,
        about: {
          ...machine.about,
          osName: "Tlonix 26.11",
          desktop: { version: "0.8.98", behind: true, latest: "0.8.110" },
        },
      },
    });
    const blocked = await page.locator(".ui-mtile").innerText();
    assert.match(blocked, /Dell-2 is on/);
    assert.match(blocked, /tlonix update/);
    assert.doesNotMatch(blocked, /offline/i);
    assert.equal(await page.getByRole("button", { name: "View screen" }).isDisabled(), true);
    assert.equal(await page.getByRole("link", { name: "View screen" }).count(), 0);
    const overflow = await page.evaluate((edge) => {
      const card = document.querySelector(".ui-mtile");
      if (!card) return "missing card";
      const box = card.getBoundingClientRect();
      if (box.right > edge + 1) return "card past the right edge";
      const bits = [...card.querySelectorAll("a, p, span")];
      const clipped = bits.find((el) => el.getBoundingClientRect().right > edge + 1);
      return clipped ? `clipped: ${(clipped.textContent ?? "").slice(0, 40)}` : "";
    }, width);
    assert.equal(overflow, "");
    await page.close();
  }
  await stage.close();
  console.log("compute-card-390: ok");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
