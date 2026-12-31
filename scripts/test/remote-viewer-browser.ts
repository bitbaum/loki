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
  "waiting-host",
  "capturing",
  "reconnecting",
  "no-picture",
  "view",
  "control",
  "away",
  "timed-out",
  "declined",
  "cannot-capture",
  "connect-timeout",
  "offline",
  "locked",
  "ice-failed",
  "ended",
  "cannot-host",
  "needs-update",
] as const;

async function main() {
  const stage = await openStage({
    label: "remote-viewer",
    entry: `
      import { RemoteScreen } from "./src/components/compute/remote/RemoteScreen";
      window.stage = Object.fromEntries(
        ["waiting","connecting","waiting-host","capturing","reconnecting","no-picture","view","control","away","timed-out","declined","cannot-capture","connect-timeout","offline","locked","ice-failed","ended","cannot-host","needs-update"].map((state) => [
          state,
          (props) => (
            <RemoteScreen
              onMode={() => {}}
              {...props}
              state={state}
              video={
                state === "view" || state === "control" || state === "away" ? (
                  <div className="flex h-full min-h-80 items-center justify-center text-text-secondary">
                    Live picture
                  </div>
                ) : undefined
              }
            />
          ),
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
        machineId: "dell-one",
      });
      if (state === "cannot-capture" || state === "ice-failed") {
        assert.equal(
          await page.getByRole("link", { name: /Open terminal on/ }).getAttribute("href"),
          "/terminal?source=machine&machine=dell-one&tab=loki-home",
        );
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      assert.equal(overflow, false, `${state} overflows at ${width}`);
      await page.screenshot({ path: path.join(WALK_DIR, `${state}-${width}.png`) });
    }
    for (const hostOs of ["darwin", "win32"]) {
      await stage.mount(page, "view", { machineName: "Dell", hostOs });
      assert(await page.getByRole("radio", { name: "Control" }).isDisabled());
      assert(await page.getByText(/currently available on Linux only/).isVisible());
    }
    await page.close();
  }
  await stage.close();
  const { chromium } = await import("playwright");
  const { consentHtml } = await import("../../desktop/src/main/remote-consent");
  const { sessionBannerHtml } = await import("../../desktop/src/main/remote-host");
  const browser = await chromium.launch({ executablePath: process.env.STAGE_CHROME });
  for (const width of [390, 1920] as const) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 1080 } });
    await page.setContent(
      consentHtml(
        {
          machineName: "G's laptop",
          permission: "view",
          sameAccount: true,
          viewerPlace: "g-latitude5420",
          viewerBrowser: "Firefox",
        },
        false,
      ),
    );
    await page.screenshot({ path: path.join(WALK_DIR, `host-consent-${width}.png`) });
    await page.setViewportSize({ width: 450, height: 490 });
    await page.setContent(
      consentHtml(
        { machineName: "Dell-1", permission: "control", sameAccount: true, viewerPlace: "Dell-2" },
        true,
      ),
    );
    assert.equal(
      await page.locator("main").evaluate((el) => el.scrollHeight <= el.clientHeight),
      true,
    );
    await page.screenshot({ path: path.join(WALK_DIR, "host-control.png") });
    await page.setViewportSize({ width: 540, height: 100 });
    await page.setContent(
      sessionBannerHtml("<img src=x> is controlling this computer", "Shared", true),
    );
    assert.equal(await page.locator("img").count(), 0);
    await page.evaluate("window.lokiBanner = {viewOnly: async () => true}; true");
    await page.getByRole("button", { name: "View only" }).click();
    await page.getByText("View only · You control this computer").waitFor();
    assert.equal(await page.getByRole("button", { name: "Stop" }).isVisible(), true);
    await page.setViewportSize({ width: 420, height: 100 });
    await page.setContent(
      sessionBannerHtml("Your other computer is viewing this computer", "View only", false),
    );
    await page.screenshot({ path: path.join(WALK_DIR, `host-indicator-${width}.png`) });
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1080 });
    await page.close();
  }
  await browser.close();
  console.log("remote-viewer-browser: ok");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
