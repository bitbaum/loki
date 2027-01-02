/**
 * The rows that say what can be done with a computer from another device, in
 * a real browser with the app's stylesheet, at phone and desktop width. Every
 * row stays inside the screen, a state stands on its label's line, and the
 * longest note (a line to run in a terminal) wraps and is not cut.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R139.1 npx tsx scripts/test/machine-reach-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;

const READY = {
  graphical: true,
  portal: true,
  canShareScreen: true,
  canControl: true,
  standing: { view: false, control: false },
};
const machine = {
  id: "local",
  name: "Dell-1",
  online: true,
  takesWork: true,
  version: "0.8.111",
  server: false,
  about: { osName: "Ubuntu 26.04" },
  screen: READY,
};
const CASES = {
  // Able, and the person at that computer is asked first.
  ready: machine,
  // The longest note there is: a line to run, which must wrap inside its row.
  missing: {
    ...machine,
    screen: {
      graphical: true,
      portal: true,
      canShareScreen: false,
      missing: ["gst-typelib"],
      family: "debian",
      canControl: true,
    },
  },
  // It reports, and nothing sent to it arrives.
  waiting: { ...machine, takesWork: false },
  // A Loki Desktop that does not say yet whether keyboard and mouse work.
  unsaid: { ...machine, screen: { graphical: true, portal: true, canShareScreen: true } },
};
const WORDS: Record<keyof typeof CASES, string[]> = {
  ready: ["Ready", "Ready", "Ready"],
  missing: ["Ready", "Not ready", "Not ready"],
  waiting: ["Not ready", "Not ready", "Not ready"],
  unsaid: ["Ready", "Ready", "Not reported"],
};

async function main() {
  const stage = await openStage({
    label: "machine-reach-browser",
    entry: `
      import { MachineReach } from "./src/components/compute/machine/MachineReach";
      window.stage = {
        rows: (props) => (
          <div className="ui-compute p-4">
            <div className="ui-compute-main">
              <MachineReach machine={props.machine} />
            </div>
          </div>
        ),
      };
    `,
  });
  if (!stage) return;

  for (const view of [
    { name: "390", width: 390, height: 844, theme: "dark" },
    { name: "390-light", width: 390, height: 844, theme: "light" },
    { name: "1920", width: 1920, height: 1080, theme: "dark" },
  ] as const) {
    const page = await stage.page(view);
    for (const [name, fixture] of Object.entries(CASES) as [keyof typeof CASES, unknown][]) {
      await stage.mount(page, "rows", { machine: fixture });
      const section = page.getByRole("region", { name: "From your other devices" });
      await section.waitFor();

      const rows = await section.locator(".ui-mrow > div").evaluateAll((els) =>
        els.map((el) => {
          const [dot, label, word] = [...el.querySelectorAll(":scope > div > span")];
          const note = el.querySelector("p");
          // A DOMRect does not survive the way back to the test: plain numbers
          // do. No named helper in here: the page would not know its wrapper.
          const [dotBox, labelBox, wordBox, row, noteBox] = [dot, label, word, el, note].map(
            (node) => {
              if (!node) return null;
              const b = node.getBoundingClientRect();
              return { left: b.left, right: b.right, top: b.top, height: b.height };
            },
          );
          return {
            label: label?.textContent ?? "",
            word: word?.textContent ?? "",
            dot: dotBox,
            labelBox,
            wordBox,
            row,
            note: note ? { box: noteBox, cut: note.scrollWidth > note.clientWidth + 1 } : null,
          };
        }),
      );
      const at = `${name} at ${view.name}`;
      assert.deepEqual(
        rows.map((r) => r.label),
        ["Terminal", "Its screen", "Its keyboard and mouse"],
        at,
      );
      assert.deepEqual(
        rows.map((r) => r.word),
        WORDS[name],
        at,
      );
      for (const r of rows) {
        assert.ok(r.row && r.labelBox && r.wordBox && r.dot, `${r.label} has no box, ${at}`);
        assert.ok(r.row.right <= view.width + 1, `${r.label} runs past the screen, ${at}`);
        // The state is on its label's line, to the right of it, never over it.
        assert.ok(r.wordBox.left >= r.labelBox.right - 1, `${r.label}: state over label, ${at}`);
        assert.ok(
          Math.abs(r.wordBox.top + r.wordBox.height / 2 - (r.dot.top + r.dot.height / 2)) < 4,
          `${r.label}: state is not on the label's line, ${at}`,
        );
        assert.ok(r.wordBox.right <= r.row.right + 1, `${r.label}: state past its row, ${at}`);
        if (r.note) {
          assert.ok(r.note.box, at);
          assert.equal(r.note.cut, false, `${r.label}: the note is cut, ${at}`);
          assert.ok(r.note.box.right <= r.row.right + 1, `${r.label}: note past its row, ${at}`);
        }
      }
      if (name === "missing") {
        // The line to run is a command of its own: whole, inside the screen,
        // with a button that copies it and is large enough for a finger.
        const row = section.locator(".ui-mrow > div").nth(1);
        assert.doesNotMatch(await row.locator("p").innerText(), /sudo/, at);
        const command = row.locator("pre");
        assert.match(await command.innerText(), /^sudo apt install python3-gi /, at);
        const box = await command.boundingBox();
        assert.ok(box && box.x + box.width <= view.width + 1, `the command is cut, ${at}`);
        assert.equal(await row.getByRole("button", { name: "Copy command" }).count(), 1, at);
        if (view.width < 768) assert.deepEqual(await smallTapTargets(page, "section button"), []);
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
        false,
        `the page scrolls sideways, ${at}`,
      );
      assert.deepEqual(stageErrors(page), [], at);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await section.screenshot({ path: path.join(WALK_DIR, `${name}-${view.name}.png`) });
      }
    }
    // Off: the section is not there at all, so nothing reads as ready.
    await stage.mount(page, "rows", { machine: { ...machine, online: false, takesWork: false } });
    await page.waitForFunction(() => !document.querySelector("section"));
    await page.close();
  }
  await stage.close();
  console.log("machine-reach-browser: ok");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
