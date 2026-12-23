/**
 * Switching between Terminal and Chat keeps the terminal's stream (R41): five
 * switches, one connection, no "Opening the screen…", and what was printed
 * meanwhile is on the screen at once.
 *
 * Run: npx tsx scripts/test/terminal-stays-attached-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { openStage, stageErrors } from "./lib/render-fixture";

type Handlers = {
  onConnected: (c: boolean) => void;
  onCached?: (c: boolean) => void;
  onReset: () => void;
  onOutput: (d: string) => void;
};
type W = { h: Handlers; connects: number; ends: number; sizes: unknown[]; live: string[] };

async function main() {
  const stage = await openStage({
    label: "terminal-stays-attached",
    entry: `import{TerminalSessionPane}from'./src/components/terminal/TerminalSessionPane';
      window.connects=0;window.ends=0;window.sizes=[];window.live=[];
      const transports={};
      const transport=(tab)=>transports[tab]??={key:tab,convertEol:true,
        connect(h){window.h=h;window.connects++;return()=>{window.ends++}},
        sendKey:async()=>{},sendResize(...a){window.sizes.push(a)}};
      const font={size:null,step(){},reset(){},sync(){}};
      const readScreenRef={current:null};
      const noop=()=>{};
      const onLive=(s)=>window.live.push(s);
      window.stage={pane:(p)=><div style={{height:600}}><TerminalSessionPane pane={p.pane} tab={p.tab??"Loki"}
        transport={transport(p.tab??"Loki")} channel="cloud" activeAgentId="claude" headerAgent="Claude"
        waitingReason={null} permission={null} setLiveState={onLive} sendReported={noop} showTerminal={noop}
        sessionDraft={null} projectKey={null} onTranscriptUnavailable={noop} rawTab={false} liveKeys={false}
        writeToSession={noop} immersive={false} font={font} setGeometry={noop} paneActions={null}
        readScreenRef={readScreenRef} showChat={noop}/></div>};`,
  });
  if (!stage) return;
  const xterm = createRequire(import.meta.url).resolve("@xterm/xterm/css/xterm.css");
  try {
    for (const width of [390, 1280]) {
      const page = await stage.page({ width, height: 800, theme: "dark" });
      const errors = stageErrors(page);
      await page.addStyleTag({ content: fs.readFileSync(xterm, "utf8") });
      const print = (text: string) =>
        page.evaluate((t) => (window as unknown as W).h.onOutput(t), text);

      await stage.mount(page, "pane", { pane: "terminal" });
      await page.waitForFunction(() => Boolean((window as unknown as W).h));
      await page.evaluate(() => {
        const h = (window as unknown as W).h;
        h.onConnected(true);
        h.onCached?.(false);
        h.onReset();
        h.onOutput("first line\r\n");
      });
      await page.locator(".xterm-rows", { hasText: "first line" }).waitFor();
      const box = await page.locator(".ui-term-host").boundingBox();
      const sized = await page.evaluate(() => (window as unknown as W).sizes.length);

      for (let i = 1; i <= 5; i++) {
        await stage.mount(page, "pane", { pane: "chat" });
        await page.locator(".ui-claude-chat").waitFor();
        assert.equal(await page.locator(".ui-term-host").isVisible(), false, "Chat covers it");
        const said = await page.evaluate(() => (window as unknown as W).live.length);
        await print(`while away ${i}\r\n`);
        await page.evaluate(() => (window as unknown as W).h.onConnected(true));
        assert.equal(
          await page.evaluate(() => (window as unknown as W).live.length),
          said,
          "a covered terminal does not speak for the session",
        );
        await stage.mount(page, "pane", { pane: "terminal" });
        assert.equal(await page.getByText("Opening the screen…").count(), 0);
        assert.equal(await page.getByText("connecting…").count(), 0);
        await page.locator(".xterm-rows", { hasText: `while away ${i}` }).waitFor();
        assert.equal(
          await page.evaluate(() => (window as unknown as W).live.at(-1)),
          "live",
          "it says so again",
        );
      }
      assert.deepEqual(
        await page.evaluate(() => {
          const w = window as unknown as W;
          return [w.connects, w.ends];
        }),
        [1, 0],
        "one connection through five switches",
      );
      assert.deepEqual(await page.locator(".ui-term-host").boundingBox(), box, "the same size");
      assert.equal(
        await page.evaluate(() => (window as unknown as W).sizes.length),
        sized,
        "the session was not resized",
      );

      // Another session: the old stream ends, and Chat alone opens none.
      await stage.mount(page, "pane", { pane: "chat", tab: "Heidi" });
      await page.waitForFunction(() => (window as unknown as W).ends === 1);
      assert.equal(await page.evaluate(() => (window as unknown as W).connects), 1);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log("terminal-stays-attached-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
