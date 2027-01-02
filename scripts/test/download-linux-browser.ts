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
              download:()=><main className="ui-pp"><div className="ui-pp-body"><DesktopDownload start={{label:"Join the waitlist",href:"/waitlist"}} version="0.8.112" macAvailable={true}/></div></main>,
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
        // The stage pads like the app; the public page does not. Same width as /download.
        await page.addStyleTag({
          content: "#content,#app{margin:0;padding:0;max-width:none;width:100%}",
        });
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
        // Each line stands on one line on a computer, and never breaks inside a word.
        const words = async () => {
          const rows = (await page.evaluate(`[...document.querySelectorAll(
            ".ui-linux .ui-public-download-command-row code")].map((code) => {
              const at = [...code.querySelectorAll(".ui-command-word")];
              return {
                lines: new Set(at.map((w) => Math.round(w.getBoundingClientRect().top))).size,
                broken: at.filter((w) => w.getBoundingClientRect().height > 30)
                  .map((w) => w.textContent),
              };
            })`)) as { lines: number; broken: string[] }[];
          assert.equal(rows.length, 2);
          for (const row of rows) {
            assert.deepEqual(row.broken, [], `${name}: a word broke`);
            if (view.width >= 1280) assert.equal(row.lines, 1, `${name}: one line`);
          }
        };
        await words();
        if (tlonix)
          assert.equal(
            await box.getByRole("link", { name: "Open Loki" }).getAttribute("href"),
            "/loki",
          );
        const card = page.locator('.ui-dl-system[aria-pressed="true"]');
        assert.doesNotMatch(await card.innerText(), /Debian|Ubuntu/);
        if (view.width < 768 && !tlonix)
          for (const way of [
            LINUX_INSTALL.does,
            LINUX_INSTALL.tlonix.line,
            LINUX_INSTALL.nixos.line,
          ])
            assert.ok(
              (await box.getByText(way).boundingBox())!.y -
                (await page.locator("#download").boundingBox())!.y <
                520,
              `${way}: on the first screen of a phone`,
            );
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
          tlonix ? ["tlonix", "nix", "most"] : ["nix", "tlonix", "most"],
        );
        assert.equal(await primaries(), 1);
        assert.match(
          (await box.getByRole("link", { name: "Read the flake" }).getAttribute("href"))!,
          /flake\.nix$/,
        );
        await words();
        if (!tlonix) await shot("nixos");
        assert.doesNotMatch(await card.innerText(), /Debian|Ubuntu/);
        await page.getByText("Other ways").click();
        await page.getByText("Debian, Ubuntu, Mint and similar").waitFor();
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
        const gaps = (await page.evaluate(`[...document.querySelectorAll(
          ".ui-sidebar-machine")].map((row) => {
            const [, name, line] = row.children;
            return [
              line.getBoundingClientRect().left - name.getBoundingClientRect().right,
              name.scrollWidth - name.clientWidth,
            ];
          })`)) as number[][];
        for (const [gap, cut] of gaps) {
          assert.ok(gap! >= 16, `name and status stand apart: ${gap}px`);
          assert.equal(cut, 0, "the name is whole");
        }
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
