// Optional real Linux input test. LOKI_TEST_XVFB=1 requires Xvfb, ImageMagick, xdotool
// and a local Chromium. Never reuse the developer's display or an OS input daemon.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { promisify } from "node:util";
import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { parseRemoteInput } from "../../../src/lib/remote-session";
import { applyRemoteInput, dropRemoteInput } from "../../../desktop/src/main/remote-input";

export async function virtualDesktop(viewer: Page) {
  const run = promisify(execFile);
  assert(
    process.env.PATH?.split(":").some((dir) => existsSync(dir + "/xdotool")),
    "xdotool required",
  );
  const dir = mkdtempSync(join(tmpdir(), "loki-display-"));
  const xvfb = spawn(
    "Xvfb",
    [
      "-fbdir",
      dir,
      "-displayfd",
      "1",
      "-screen",
      "0",
      "640x360x24",
      "-nolisten",
      "tcp",
      "-noreset",
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const old = process.env;
  let browser: import("playwright").Browser | undefined;
  try {
    const [raw] = await once(xvfb.stdout, "data", { signal: AbortSignal.timeout(5000) });
    const number = String(raw).trim();
    assert(/^\d+$/.test(number));
    process.env = { ...old, DISPLAY: ":" + number, WAYLAND_DISPLAY: "", XDG_SESSION_TYPE: "x11" };
    browser = await chromium.launch({
      headless: false,
      executablePath: process.env.STAGE_CHROME,
      args: [
        "--ozone-platform=x11",
        "--window-size=640,360",
        "--window-position=0,0",
        "--disable-background-timer-throttling",
      ],
    });
    const host = await browser.newPage({ viewport: null });
    await host.setContent(`<title>Remote input test</title><style>
      body{margin:0;background:#182336;color:#fafafa;font:16px sans-serif}
      header{padding:12px 22px;display:flex;justify-content:space-between}
      textarea{display:block;box-sizing:border-box;width:100%;height:calc(100vh - 44px);border:0;
        border-left:10px solid #236acd;padding:20px;background:#e7edfa;color:#102229;font:26px monospace}
      body[data-clicked][data-complete] textarea{background:#daf4e8;border-color:#1fbc41}
    </style><header>Test document <span>Virtual desktop</span></header>
    <textarea placeholder="Click here and type"></textarea>
    <script>
      document.addEventListener("input",event=>{
        document.body.dataset.complete = event.target.value;
        if (!["test","samplea"].includes(event.target.value)) delete document.body.dataset.complete;
      });
      document.addEventListener("click",()=>document.body.dataset.clicked="yes");
      document.addEventListener("wheel",()=>document.body.dataset.scroll="yes");
    </script>`);
    await host.bringToFront();
    let failure: unknown;
    // Read only this Xvfb's private framebuffer, including the window borders.
    await viewer.exposeFunction("testFrame", async () => {
      const { stdout } = await run(
        "magick",
        ["xwd:" + join(dir, "Xvfb_screen0"), "-quality", "85", "jpeg:-"],
        { encoding: "buffer" },
      );
      return stdout.toString("base64");
    });
    let active = true;
    let last = Promise.resolve();
    await viewer.exposeFunction("testLinuxInput", async (raw: unknown) => {
      if (!active) return;
      const parsed = parseRemoteInput(raw);
      assert(parsed.ok);
      try {
        last = applyRemoteInput(parsed.input);
        await last;
      } catch (e) {
        failure = e;
      }
    });
    return {
      async verify(text: string) {
        await host.waitForFunction(
          (value) =>
            document.body.dataset.clicked === "yes" &&
            document.body.dataset.scroll === "yes" &&
            document.querySelector("textarea")?.value === value,
          text,
          { timeout: 5000 },
        );
        await viewer.waitForFunction(
          () => {
            const video = document.querySelector("video");
            if (!video) return false;
            const ctx = document.createElement("canvas").getContext("2d")!;
            ctx.drawImage(video, 0, 0, 20, 20);
            const [, green, blue] = ctx.getImageData(8, 14, 1, 1).data;
            return green > 205 && green > blue + 5;
          },
          undefined,
          { timeout: 5000 },
        );
        if (failure) throw failure;
        console.log(
          "Virtual desktop received click, wheel and expected text. Viewer decoded the changed desktop.",
        );
      },
      async close() {
        active = false;
        dropRemoteInput();
        await last.catch(() => {});
        await browser!.close().finally(() => {
          xvfb.kill();
          rmSync(dir, { recursive: true, force: true });
          process.env = old;
        });
      },
    };
  } catch (e) {
    await browser?.close();
    xvfb.kill();
    rmSync(dir, { recursive: true, force: true });
    process.env = old;
    throw e;
  }
}
