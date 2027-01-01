/**
 * /download for a Linux visitor, and the sidebar's computers, in a real
 * browser. The page never claims a distro: only a "Tlonix/" token in the
 * browser's own name does. The sidebar lists two local computers.
 *
 *   WALK_DIR=docs/walks/... npx tsx scripts/test/download-linux-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import {
  LINUX_INSTALL,
  LINUX_INSTALL_LINE,
  NIX_INSTALL_LINE,
} from "../../src/config/linux-install";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";

const { WALK_DIR } = process.env;
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36";
const machine = (over: object) => ({
  on: true,
  takesWork: true,
  lastSeen: new Date().toISOString(),
  sessions: [],
  care: [],
  aiTools: null,
  ...over,
});
const views: (StageView & { name: string })[] = [
  { name: "390", width: 390, height: 844, theme: "dark" },
  { name: "1280", width: 1280, height: 800, theme: "light" },
  { name: "1920", width: 1920, height: 1080, theme: "dark" },
];

async function main() {
  const stage = await openStage({
    label: "download-linux",
    entry: `import{DesktopDownload}from'./src/components/public/DesktopDownload';
            import{Sidebar}from'./src/components/shell/Sidebar';
            window.stage={
              download:()=><main className="ui-pp"><div className="ui-pp-body"><DesktopDownload start={{label:"Open Loki",href:"/"}} version="0.8.112" macAvailable={true}/></div></main>,
              sidebar:()=><Sidebar collapsed={false} latestVersion="0.8.112" onToggleCollapsed={()=>{}}/>};`,
    routes: {
      "/api/v1/status": {
        status: {
          machines: [
            machine({ channel: "cloud", name: "Loki Cloud" }),
            machine({
              channel: "local",
              computer: "aaaaaaaa-1",
              name: "Dell one",
              sessions: [{ tab: "heidi", state: "working" }],
            }),
          ],
          computers: [
            { id: "aaaaaaaa-1", name: "Dell one", on: true },
            { id: "bbbbbbbb-2", name: "Dell two", on: true },
          ],
          readAt: new Date().toISOString(),
        },
      },
    },
  });
  if (!stage) return;
  try {
    for (const { name, ...view } of views) {
      for (const tlonix of [false, true]) {
        const page = await stage.page(view);
        const ua = JSON.stringify(tlonix ? `${LINUX} Tlonix/26.11` : LINUX);
        // As text: a function would carry tsx's own helper into the page.
        await page.evaluate(`Object.defineProperty(navigator,"userAgent",{get:()=>${ua}})`);
        await stage.mount(page, "download");
        const box = page.locator(".ui-linux");
        await box.waitFor();
        // Top to bottom, where each of the three ways stands.
        const order = async () => {
          const text = await box.innerText();
          const at = {
            most: LINUX_INSTALL_LINE,
            tlonix: LINUX_INSTALL.tlonix.line,
            nix: NIX_INSTALL_LINE,
          };
          for (const words of Object.values(at)) assert.ok(text.includes(words), words);
          return Object.entries(at)
            .sort(([, a], [, b]) => text.indexOf(a) - text.indexOf(b))
            .map(([way]) => way);
        };
        const here = box.getByText("You’re on Tlonix");
        const primaries = () =>
          page
            .locator("#download .ui-btn-primary:visible, #download .ui-public-download-cta:visible")
            .count();
        assert.deepEqual(
          await order(),
          tlonix ? ["tlonix", "most", "nix"] : ["most", "tlonix", "nix"],
        );
        assert.equal(
          await here.count(),
          tlonix ? 1 : 0,
          "a distro is named only when the browser says it",
        );
        assert.equal(await primaries(), 1, "one primary button");
        await box.getByText(LINUX_INSTALL.does).waitFor();
        const shot = (what: string) =>
          WALK_DIR
            ? page
                .locator("#download")
                .screenshot({ path: path.join(WALK_DIR, `part-${what}-${name}.png`) })
            : null;
        await shot(tlonix ? "tlonix" : "linux");

        await box.getByRole("button", { name: "NixOS" }).click();
        assert.deepEqual(
          await order(),
          tlonix ? ["tlonix", "nix", "most"] : ["nix", "most", "tlonix"],
        );
        assert.equal(await primaries(), 1);
        assert.match(
          (await box.getByRole("link", { name: "Read the flake" }).getAttribute("href"))!,
          /flake\.nix$/,
        );
        if (!tlonix) await shot("nixos");
        await page.getByText("Other ways").click();
        assert.equal(await primaries(), 1, "still one with the other ways open");
        assert.deepEqual(
          view.width < 768 ? await smallTapTargets(page, ".ui-linux button, .ui-linux a") : [],
          [],
        );
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
          `${name}: nothing runs off the side`,
        );
        assert.deepEqual(stageErrors(page), []);
        await page.close();
      }

      const page = await stage.page(view);
      await stage.mount(page, "sidebar");
      if (view.width < 768) {
        await page.locator(".ui-sidebar").waitFor({ state: "attached" });
        assert.equal(await page.locator(".ui-sidebar").isVisible(), false, "no sidebar on a phone");
      } else {
        await page.locator(".ui-sidebar-machine").nth(2).waitFor();
        assert.deepEqual(
          (await page.locator(".ui-sidebar-machine").allInnerTexts()).map((l) =>
            l.replace(/\s+/g, " ").trim(),
          ),
          ["Loki Cloud On", "Dell one Working on 1 session", "Dell two On"],
        );
        assert.equal(await page.getByText("v0.8.112", { exact: true }).count(), 1);
      }
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `sidebar-${name}.png`), fullPage: true });
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("download-linux-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
