import assert from "node:assert/strict";
import fs from "node:fs";
import { openStage, stageErrors } from "./lib/render-fixture";

// Only the portal, Electron IPC and HTTP/SSE transport are simulated. Run the
// shipped host renderer and viewer with two real WebRTC peers in Chromium.
async function main() {
  const stage = await openStage({
    label: "remote-media",
    entry: `import { RemoteViewer } from "./src/components/compute/remote/RemoteViewer";
      window.stage = { viewer: () => <RemoteViewer machineId="test" machineName="Desk" permission="view"/> };`,
  });
  assert(stage, "A Chromium browser is required");
  try {
    for (const [width, stall] of [
      [390, false],
      [1920, false],
      [390, true],
    ] as const) {
      const page = await stage.page({ width, height: width === 390 ? 844 : 1080, theme: "dark" });
      const html = fs.readFileSync("desktop/resources/remote-host.html", "utf8");
      await page.route("**/host?*", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: html.replace(
            "<script>",
            `<script>
        window.lokiRemote = parent.bridge;
        </script><script>`,
          ),
        }),
      );
      await page.addScriptTag({ content: "window.__name = value => value" });
      await page.evaluate((stall) => {
        const frame = document.createElement("iframe");
        frame.hidden = true;
        let send: ((signal: unknown) => void) | undefined;
        let permission = "view";
        const queue: unknown[] = [];
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext("2d")!;
        let n = 0;
        let dispatch: (event: Event) => boolean;
        document.addEventListener("test-stop", () =>
          dispatch(new MessageEvent("signal", { data: JSON.stringify({ type: "hangup" }) })),
        );
        let timer: number;
        Object.assign(window, {
          bridge: {
            stage: (name: string) => {
              if (name === "first-encoded-frame") document.body.dataset.encoded = "yes";
            },
            signal: (s: unknown) =>
              dispatch(new MessageEvent("signal", { data: JSON.stringify(s) })),
            input: (event: { kind: string }) => (document.body.dataset.input = event.kind),
            onSignal: (cb: (signal: unknown) => void) => {
              send = cb;
              queue.splice(0).forEach(cb);
            },
            onFrame: (cb: (jpeg: ArrayBuffer) => void) =>
              (timer = window.setInterval(() => {
                if (stall) return;
                ctx.fillStyle = n++ % 2 ? "red" : "blue";
                ctx.fillRect(0, 0, 640, 360);
                canvas.toBlob(async (b) => cb(await b!.arrayBuffer()), "image/jpeg");
              }, 80)),
            failed: () =>
              dispatch(
                new MessageEvent("signal", {
                  data: JSON.stringify({ type: "need-consent", reason: "cannot-capture" }),
                }),
              ),
            stop: () => {},
          },
          EventSource: class extends EventTarget {
            constructor() {
              super();
              dispatch = this.dispatchEvent.bind(this);
              send = undefined;
              frame.src = "/host?portal=1&permission=" + permission;
              document.body.append(frame);
              queueMicrotask(() => {
                for (const signal of [
                  { type: "allowed", permission },
                  { type: "need-consent", reason: "waiting-host" },
                ]) {
                  dispatch(new MessageEvent("signal", { data: JSON.stringify(signal) }));
                }
              });
            }
            close() {
              clearInterval(timer);
              frame.remove();
            }
          },
          fetch: async (_url: string, options: RequestInit) => {
            const { signal, permission: mode } = JSON.parse(String(options.body));
            if (mode) permission = document.body.dataset.deny ? "view" : mode;
            if (signal) {
              if (send) send(signal);
              else queue.push(signal);
            }
            return Response.json({ session: { id: "test" }, iceServers: [] });
          },
        });
      }, stall);
      await stage.mount(page, "viewer", {});
      try {
        if (stall) {
          await page.getByText("Starting screen sharing on Desk").waitFor({ timeout: 2500 });
          assert.equal(await page.getByText("Waiting for someone at Desk").count(), 0);
          await page.getByText("Desk couldn’t share its screen").waitFor({ timeout: 6500 });
          assert.equal(await page.getByText("Live", { exact: true }).count(), 0);
          continue;
        }
        await page.waitForFunction(
          () => {
            const v = document.querySelector("video");
            return (
              v &&
              v.videoWidth === 640 &&
              v.videoHeight === 360 &&
              v.currentTime > 0 &&
              v.getBoundingClientRect().width > 0
            );
          },
          undefined,
          { timeout: 5000 },
        );
        assert(await page.getByText("Live", { exact: true }).isVisible());
        await page.waitForFunction(() => document.body.dataset.encoded === "yes", undefined, {
          timeout: 3000,
        });
        await page.locator("video").click({ timeout: 3000 });
        assert.equal(await page.evaluate(() => document.body.dataset.input), undefined);
        await page.getByText("Control", { exact: true }).click({ timeout: 3000 });
        await page.getByText("You’re controlling Desk").waitFor({ timeout: 5000 });
        await page.locator("video").click({ timeout: 3000 });
        await page.waitForFunction(() => document.body.dataset.input === "up", undefined, {
          timeout: 3000,
        });
        await page.locator("video").hover();
        await page.mouse.wheel(0, 80);
        await page.waitForFunction(() => document.body.dataset.input === "scroll", undefined, {
          timeout: 3000,
        });
        if (width === 390) {
          await page.getByText("Keyboard", { exact: true }).click({ timeout: 3000 });
          await page.getByLabel("Type on Desk").fill("test");
          await page.getByRole("button", { name: "Type", exact: true }).click();
          await page.waitForFunction(() => document.body.dataset.input === "type", undefined, {
            timeout: 3000,
          });
        } else {
          await page.locator("video").press("a");
          await page.waitForFunction(() => document.body.dataset.input === "key", undefined, {
            timeout: 3000,
          });
        }
        await page.getByText("View only", { exact: true }).click({ timeout: 3000 });
        await page.getByText("Live", { exact: true }).waitFor({ timeout: 5000 });
        assert.equal(await page.getByText("You’re controlling Desk").count(), 0);
        assert.deepEqual(stageErrors(page), []);
        await page.evaluate(() => {
          document.body.dataset.deny = "yes";
        });
        await page.getByText("Control", { exact: true }).click({ timeout: 3000 });
        await page.getByText(/Control wasn’t granted/).waitFor({ timeout: 5000 });
        await page.getByText("Live", { exact: true }).waitFor({ timeout: 5000 });
        assert.equal(await page.getByText("You’re controlling Desk").count(), 0);
        await page.evaluate(() => document.dispatchEvent(new Event("test-stop")));
        await page.getByText("This session ended").waitFor({ timeout: 3000 });
        assert.equal(await page.getByText("Live", { exact: true }).count(), 0);
        assert.deepEqual(stageErrors(page), []);
        console.log(width, "decoded live video, denied control and stopped");
      } finally {
        console.log(await page.locator("video").count(), "video elements", stageErrors(page));
        await page.close();
      }
    }
  } finally {
    await stage.close();
  }
}
void main();
