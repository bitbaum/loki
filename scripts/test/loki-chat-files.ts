import assert from "node:assert/strict";
import { openStage, stageErrors } from "./lib/render-fixture";

async function main() {
  const stage = await openStage({
    label: "loki-chat-files",
    entry: `import {LokiComposer} from "./src/components/loki/Composer";
 import {ChatScreen} from "@bitbaum/chatkit/react";
 import {StartScreen} from "./src/components/loki/StartScreen";
 window.stage={chat:()=> <div className="ui-loki-stage ui-loki-stage-empty" style={{height:"95vh"}}>
 <ChatScreen composer={<LokiComposer sending={false} disabled={false} onStop={()=>{}} onTalk={()=>{}} projectCount={2} onOpenProjects={()=>{}} onSend={(text,model,files)=>document.body.dataset.sent=JSON.stringify({text,files})}/>}>
 <StartScreen conversations={[]} loading={false} railPinned onResume={()=>{}} onBrowseAll={()=>{}} onBuild={()=>{}}/>
 </ChatScreen></div>};`,
    modules: {
      "@/hooks/use-status":
        'export const useStatus=()=>({stale:false,status:{screens:[{id:"remote",name:"Studio"},{id:"here",name:"Here"}]}})',
      "@/hooks/use-current-machine": 'export const useCurrentMachine=()=>({machineId:"here"})',
      "./StartToday": "export const StartToday=()=>null",
      "./BuildSuggestions": "export const BuildSuggestions=()=>null",
      "./ThreadRail": "export const rowProject=()=>null,stateInputOf=()=>({})",
      "@/components/loki/ModelPicker": "export const ModelPicker=()=> <button>Auto</button>",
    },
  });
  assert(stage);
  try {
    for (const width of [390, 1920]) {
      const page = await stage.page({ width, height: width === 390 ? 844 : 900, theme: "dark" });
      page.setDefaultTimeout(4000);
      await stage.mount(page, "chat");
      assert.equal(
        await page.getByRole("link", { name: "Compute" }).getAttribute("href"),
        "/compute",
      );
      assert.equal(
        await page.getByRole("link", { name: "View Studio" }).getAttribute("href"),
        "/compute/machines/remote/control",
      );
      assert.equal(await page.getByRole("link", { name: "View Here" }).count(), 0);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      if (process.env.WALK_DIR)
        await page.screenshot({ path: process.env.WALK_DIR + "/chat-" + width + ".png" });
      const picker = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: /attach a screenshot or file/i }).click();
      if (width === 390) await page.getByRole("button", { name: "Files", exact: true }).click();
      await (
        await picker
      ).setFiles({
        name: "example.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("working attachment"),
      });
      await page.getByText("example.txt", { exact: false }).first().waitFor();
      const field = page.locator("textarea").first();
      await field.evaluate((el) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(["dropped"], "drop.txt", { type: "text/plain" }));
        el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      });
      await page.getByText("drop.txt", { exact: false }).first().waitFor();
      await field.evaluate(async (el) => {
        const canvas = document.createElement("canvas");
        canvas.width = 40;
        canvas.height = 30;
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([blob], "shot.png", { type: "image/png" }));
        el.dispatchEvent(
          new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
        );
      });
      await page.locator(".ck-composer img").first().waitFor();
      await field.fill("Read this");
      await page.locator(".ck-submit button:not(.ui-loki-talk)").last().click();
      await page.waitForFunction(() => !!document.body.dataset.sent);
      const sent = JSON.parse(await page.evaluate(() => document.body.dataset.sent!));
      assert.equal(sent.text, "Read this");
      assert.equal(sent.files[0].content, "working attachment");
      assert.equal(sent.files[1].content, "dropped");
      assert.equal(sent.files[2].kind, "image");
      assert.ok(sent.files[2].dataBase64.length > 0);
      assert.deepEqual(stageErrors(page), []);
      console.log(width, "attachment delivered to Loki send handler");
      await page.close();
    }
  } finally {
    await stage.close();
  }
}
void main();
