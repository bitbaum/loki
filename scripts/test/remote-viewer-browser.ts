/**
 * The remote viewer screens at phone and desktop width. Screenshots go to
 * WALK_DIR when set, and are CI artifacts, not files in git.
 *
 * Run: npx tsx scripts/test/remote-viewer-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR ?? path.join(".tmp", "remote-viewer");
const states = [
  "waiting",
  "connecting",
  "view",
  "control",
  "away",
  "timed-out",
  "declined",
  "cannot-capture",
  "connect-timeout",
  "offline",
  "ended",
] as const;

async function main() {
  const stage = await openStage({
    label: "remote-viewer",
    entry: `
      import { RemoteScreen } from "./src/components/compute/remote/RemoteScreen";
      window.stage = Object.fromEntries(
        ["waiting","connecting","view","control","away","timed-out","declined","cannot-capture","connect-timeout","offline","ended"].map((state) => [
          state,
          (props) => <RemoteScreen {...props} state={state} />,
        ]),
      );`,
  });
  if (!stage) return;
  fs.mkdirSync(WALK_DIR, { recursive: true });
  for (const width of [390, 1920] as const) {
    const page = await stage.page({
      width,
      height: width === 390 ? 844 : 1080,
      theme: "dark",
    });
    for (const state of states) {
      await stage.mount(page, state, {
        state,
        machineName: "G's laptop",
        countdownMs: state === "connecting" ? 18_000 : 102_000,
        lastSeen: "3 hours ago",
        hostOs: "Linux",
      });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      assert.equal(overflow, false, `${state} overflows at ${width}`);
      await page.screenshot({ path: path.join(WALK_DIR, `${state}-${width}.png`) });
    }
    await page.close();
  }
  await stage.close();
  console.log("remote-viewer-browser: ok");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
