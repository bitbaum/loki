/**
 * The terminal's sessions on a phone, in a real browser.
 *
 * Asked for from a phone (2026-10-17): several sessions open at once,
 * "nothing cluttered, nothing dysfunctional". They were a row of tabs in the
 * header until 2026-10-19, when the "+" beside them scrolled off the edge with
 * two open; now the header names the one you are in, as a chat app does, and
 * its name opens the rest. The rules a phone width can break:
 *   - the header is one line however many sessions are open, and says how many;
 *   - the session's whole name fits;
 *   - the sheet behind the name lists every session with what it is doing,
 *     switches with one tap, and starts a new one;
 *   - "New session" opens the start form, which names a busy project and
 *     offers a second session beside it, never a replacement.
 *
 * Screenshots go to .tmp/terminal-tabs/ for a person to look at.
 * Run: npx tsx scripts/test/terminal-tabs-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { chromium } from "playwright";
import tailwind from "@tailwindcss/postcss";

async function main() {
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss") as (
    plugins: unknown[],
  ) => { process(css: string, options: { from: string }): Promise<{ css: string }> };
  const from = path.resolve("src/app/globals.css");
  const styles = await postcss([tailwind()]).process(fs.readFileSync(from, "utf8"), { from });
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';
        import{TerminalMobileHeader}from'./src/components/terminal/TerminalMobileHeader';
        import{TerminalNewSessionSheet}from'./src/components/terminal/TerminalNewSessionSheet';
        import{TerminalSessionNotice}from'./src/components/terminal/TerminalSessionNotice';
        import{TerminalSessionSheet}from'./src/components/terminal/TerminalSessionSheet';
        import{SESSION_STATUS_WORDS}from'./src/lib/session-status';
        const q=new URLSearchParams(location.search);
        const all=[{id:'substrata',label:'substrata',status:'working',badge:'claude'},{id:'orangecat',label:'orangecat',status:'needs-you'},
          {id:'substrata~1a2b3c4d',label:'substrata 2',status:'done'},{id:'heidi',label:'heidi',status:'idle'}];
        function App(){
          if(q.has('empty'))return <main className="app-page app-page-compact"><TerminalMobileHeader title="Loki Cloud" state="idle" builder="Loki Cloud" sessionCount={0} backHref="/inbox" onOpenSheet={()=>{}} onOpenMore={()=>{}}/></main>;
          const sessions=all.slice(0,Number(q.get('n')||1));
          const [active,setActive]=useState(sessions[0].id);
          const [open,setOpen]=useState(q.has('new'));
          const [sheet,setSheet]=useState(false);
          window.__active=active;
          return <main className="app-page app-page-compact">
            <TerminalMobileHeader title={sessions.find(s=>s.id===active).label} agent="Claude" state="live"
              status={sessions.find(s=>s.id===active).status} statusWords={SESSION_STATUS_WORDS[sessions.find(s=>s.id===active).status]} builder="Loki Cloud" sessionCount={sessions.length}
              backHref="/inbox" onOpenSheet={()=>setSheet(true)} onOpenMore={()=>{}}
              view="chat" onViewChange={()=>{}}/>
            {sheet&&<TerminalSessionSheet onClose={()=>setSheet(false)} source="cloud" sources={['cloud','machine']}
              onSourceChange={()=>{}} tabs={sessions.map(s=>({id:s.id,label:s.label,status:q.has('nostatus')&&s.id==='heidi'?null:s.status,statusWords:q.has('nostatus')&&s.id==='heidi'?null:SESSION_STATUS_WORDS[s.status],badge:s.badge}))} activeTab={active}
              onSelectTab={setActive} onCloseTab={()=>{}} onNewSession={()=>setOpen(true)}
              agents={q.has('agents')?[{id:'claude',label:'Claude'},{id:'grok',label:'Grok'}]:[]} activeAgentId="claude"
              onSwitchAgent={(id)=>{window.__switched=id}} switchingAgent={false} agentSwitchDisabledReason={null}
              machineOffline={q.has('agents')}/>}
            {q.has('notice')&&<TerminalSessionNotice tabs={sessions} onOpen={setActive}
              news={{statuses:{},notice:{tab:'orangecat',status:'needs-you',words:'Needs you'},dismissNotice(){}}}/>}
            {open&&<TerminalNewSessionSheet onClose={()=>setOpen(false)}
              projects={[{name:'substrata',dir:'/d/substrata',agentPref:null},{name:'orangecat',dir:'/d/orangecat',agentPref:null}]}
              agents={[{id:'claude',label:'Claude'}]} defaultAgent="claude" activeProject="substrata"
              channel="cloud" openTabs={sessions.map(s=>s.id)} currentTab={q.has('cur')?active:null} onStarted={()=>{}} onOpenSession={setActive}/>}
          </main>;
        }
        createRoot(document.getElementById('app')).render(<App/>);`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "navigation-fixture",
        setup(b) {
          b.onResolve({ filter: /^next\/navigation$/ }, () => ({
            path: "navigation",
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            loader: "js",
            contents:
              "export const useRouter=()=>({push(){},replace(){},refresh(){},back(){},prefetch(){}});export const useSearchParams=()=>new URLSearchParams(location.search);export const usePathname=()=>'/terminal';",
          }));
        },
      },
    ],
  });
  const shots = path.resolve(".tmp/terminal-tabs");
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    for (const width of [320, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 700 } });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => {
        (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "production" } };
      });
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (url.includes("/api/terminal/launch-options")) {
          return route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              machines: [
                {
                  id: "cloud",
                  name: "Loki Cloud",
                  online: true,
                  lastSeen: "2026-12-21T19:00:00.000Z",
                  lastSeenLabel: "20:00",
                  memAvailableMb: 8000,
                  memTotalMb: 16000,
                  memoryLabel: "8 GB free",
                  sessions: ["substrata", "orangecat"],
                  sessionCount: 2,
                  readyTools: ["Claude"],
                  tools: [
                    {
                      id: "claude",
                      label: "Claude",
                      command: "claude",
                      install: "npm i -g @anthropic-ai/claude-code",
                      lastResort: false,
                      accountSwitch: false,
                      state: "ready",
                      reason: "Ready",
                      action: null,
                      actionLabel: null,
                      checkedAt: null,
                      resetAt: null,
                      models: [],
                      modelsReadAt: null,
                      modelsUnavailable: null,
                      supportsEffort: true,
                      startable: true,
                    },
                  ],
                  extraTools: [],
                  disabledReason: null,
                },
              ],
              projects: [
                {
                  name: "substrata",
                  dir: "/d/substrata",
                  agentPref: null,
                  openSessions: ["substrata"],
                },
                { name: "orangecat", dir: "/d/orangecat", agentPref: null, openSessions: [] },
              ],
              recommended: {
                machineId: "cloud",
                toolId: "claude",
                model: "auto",
                effort: "auto",
                project: "substrata",
              },
            }),
          });
        }
        return route.fulfill({
          contentType: "text/html",
          body: `<style>${styles.css}html,body{font-family:system-ui,sans-serif!important}</style><div id="app"></div>`,
        });
      });
      const mount = async (query: string) => {
        await page.goto(`http://tabs.fixture/terminal${query}`);
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        await page.locator(".ui-term-mhead").waitFor();
      };
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

      const headRows = () =>
        page
          .locator(".ui-term-mhead-row")
          .evaluate((e) => Math.round(e.getBoundingClientRect().height));

      // Nothing open: the title is the builder, and the line under it does
      // not say it twice.
      await mount("?empty=1");
      assert.equal(await page.locator(".ui-term-mhead-sub").count(), 0, "no repeated builder");

      // One session: the name, then what it is doing and who runs it.
      await mount("?n=1");
      assert.equal(await page.locator(".ui-term-mhead-sub").textContent(), "Working · Claude");
      assert.equal(await overflow(), false);
      await page.screenshot({ path: path.join(shots, `${width}-one.png`) });

      // Four sessions: still one line. The count and the builder are in the
      // sheet behind the name, not on the line (DLE-13: one slim header).
      await mount("?n=4");
      assert.ok((await headRows()) <= 48, "the header stays one row with four sessions");
      assert.equal(await page.locator(".ui-term-mhead-sub").textContent(), "Working · Claude");
      assert.equal(await overflow(), false, "nothing pushes the page sideways");
      const title = await page
        .locator(".ui-term-mhead-title")
        .evaluate((e) => ({ width: e.clientWidth, textWidth: e.scrollWidth }));
      assert(
        title.width >= title.textWidth,
        `the current session keeps its whole name (${title.width} < ${title.textWidth})`,
      );
      for (const name of ["Back to Inbox", /^More/])
        assert(
          (await page
            .getByRole(typeof name === "string" ? "link" : "button", { name })
            .boundingBox())!.height >= 44,
        );
      await page.screenshot({ path: path.join(shots, `${width}-four.png`) });

      // The name opens every session, each saying what it is doing; one tap
      // switches.
      await page.locator(".ui-term-mhead-btn").click();
      const sheet = page.getByRole("dialog", { name: "Sessions" });
      await sheet.getByRole("heading", { name: "Open now", exact: true }).waitFor();
      assert.equal(
        await sheet.getByText("Needs you", { exact: true }).count(),
        1,
        "a session waiting says so",
      );
      await page.screenshot({ path: path.join(shots, `${width}-sheet.png`) });
      await sheet.getByRole("button", { name: /^orangecat/ }).click();
      assert.equal(
        await page.evaluate(() => (window as unknown as { __active: string }).__active),
        "orangecat",
      );
      assert.equal(await page.locator(".ui-term-mhead-title").textContent(), "orangecat");

      // And starts another.
      await page.locator(".ui-term-mhead-btn").click();
      await sheet.getByRole("button", { name: "New session" }).click();
      await page.getByRole("button", { name: "Start another" }).waitFor();

      // News from another session: one line, with Open.
      await mount("?n=4&notice=1");
      await page.getByRole("status").getByText("needs you").waitFor();
      await page.getByRole("status").getByRole("button", { name: "Open" }).click();
      assert.equal(
        await page.evaluate(() => (window as unknown as { __active: string }).__active),
        "orangecat",
      );
      assert.equal(await overflow(), false);
      await page.screenshot({ path: path.join(shots, `${width}-notice.png`) });

      // "+" on a busy project offers a second session beside it.
      await mount("?n=2&new=1");
      await page.getByRole("dialog").waitFor();
      const text = await page.getByRole("dialog").innerText();
      assert(/already has a session/.test(text), "a busy project says so");
      assert.equal(await page.getByRole("button", { name: "Start another" }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Open it" }).count(), 1);
      assert.equal(await overflow(), false);
      await page.screenshot({ path: path.join(shots, `${width}-new.png`) });

      // "+" from inside the busy session keeps that project and offers Open it
      // / Start another, never a silent replacement.
      await mount("?n=1&new=1&cur=1");
      await page.getByRole("dialog").waitFor();
      assert.equal(await page.locator("#terminal-launch-project").inputValue(), "substrata");
      assert(/already has a session/.test(await page.getByRole("dialog").innerText()));
      assert.equal(await page.getByRole("button", { name: "Start another" }).count(), 1);

      // Every row says "Agent · state", the agent by name; switching the agent
      // arms first and confirms; an offline computer says so.
      await mount("?n=4&agents=1&nostatus=1");
      await page.locator(".ui-term-mhead-btn").click();
      const rows = page.getByRole("dialog", { name: "Sessions" });
      await rows.getByText("Claude · Working", { exact: true }).waitFor();
      assert.equal(
        await rows.getByText(/^(?:open|idle|live|ready)$/i).count(),
        0,
        "a session whose status is not known claims none",
      );
      await rows.getByText(/^Offline: open Loki Desktop/).waitFor();
      await rows.getByRole("button", { name: /^Grok/ }).click();
      assert.equal(
        await page.evaluate(() => (window as unknown as { __switched?: string }).__switched),
        undefined,
        "one tap does not switch",
      );
      await rows.getByText("Switch to Grok? Claude stops here", { exact: true }).waitFor();
      await page.screenshot({ path: path.join(shots, `${width}-agent-armed.png`) });
      await rows.getByRole("button", { name: "Switch", exact: true }).click();
      assert.equal(
        await page.evaluate(() => (window as unknown as { __switched?: string }).__switched),
        "grok",
      );
      assert.equal(await overflow(), false);
      await page.screenshot({ path: path.join(shots, `${width}-agents.png`) });

      assert.deepEqual(errors, []);
      console.log(
        `✓ ${width}px: one header line for one or four sessions, the sheet lists and switches them, and a second session beside a busy one`,
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
