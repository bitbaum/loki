// /terminal as one integrated page: the real TerminalPageClient in the app's
// frame, its data hooks stubbed, at a phone and a desktop width, light and dark.
//
// What it pins is what the owner found on the live page on 2026-12-01:
// two navigations stacked ("Chat | Terminal" over "Chat | Terminal |
// Browser"), a compaction wall and "No recent update from the agent" instead
// of the session, a cramped terminal, a box that differed per view, and no
// button that said what to do next. Now: ONE box under every view, a draft
// that survives a switch, ONE primary button whose word follows the session
// (Reply · Stop · Send), the terminal given the height, and Claude Code's
// compaction summary folded to a line.
// Run: npx tsx scripts/test/terminal-page-browser.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";
import tailwind from "@tailwindcss/postcss";
import { TERMINAL_RAIL_STORAGE_KEY as RAIL_KEY } from "@/config/terminal-modes";

const SCREEN = [
  "\x1b[1m✻ Welcome to Claude Code\x1b[0m",
  "",
  ...Array.from({ length: 60 }, (_, i) =>
    i % 3 === 0
      ? `\x1b[32m⏺\x1b[0m Bash(pnpm run test:unit -- --filter terminal-${i})`
      : `  ⎿  line ${i}: ✓ passed`,
  ),
  // Links on screen: from 768px up the link bar listed every one as a row
  // and left the terminal ~140px tall (owner, 2026-12-02).
  ...[1601, 1602, 1603, 1604, 1605].map((n) => `  https://github.com/bitbaum/loki/pull/${n}`),
  "",
  "\x1b[32m⏺\x1b[0m Pushed the fix. Should I also open the pull request?",
].join("\r\n");

const MODULES: Record<string, string> = {
  "next/navigation":
    "export const usePathname=()=>'/terminal';export const useRouter=()=>({push(){},replace(){},refresh(){},prefetch(){}});export const useSearchParams=()=>new URLSearchParams(window.fixture.search);",
  "@/hooks/use-claude-transcript":
    "export const useClaudeTranscript=(tab)=>tab?window.fixture.transcript:{items:[],connected:false,received:false,sessionId:null};",
  "./use-terminal-tabs":
    "export const useTerminalTabs=()=>({tabs:['petvity','loki'],loading:false,gatedMessage:null,offline:false,presence:{builderPresence:{cloud:true,local:false},cloudScope:'shared',cloudBuilderAllowed:true,runtimeAvailable:false}});",
  "./use-session-statuses":
    "export const useSessionStatuses=()=>({statuses:window.fixture.statuses,notice:null,dismissNotice(){}});",
  "@/hooks/use-fleet-project": "export const useFleetProject=()=>'petvity';",
  "./terminal-transport": `export class SessionInputError extends Error{};export function workspaceTransport(){return{key:'w',convertEol:false,connect(){return()=>{}},sendKey:async()=>{},sendResize(){}}};export function runnerTransport(tab){return{key:'r:'+tab,convertEol:false,connect(h){const t=setTimeout(()=>{h.onCached&&h.onCached(false);h.onConnected(true);h.onReset();h.onOutput(${JSON.stringify(SCREEN)})},50);return()=>clearTimeout(t)},sendKey:async(b)=>{window.written.push(b)},sendResize(){}}}`,
};

const CONTEXT = {
  agents: {
    defaultAgent: "claude",
    agents: [{ id: "claude", label: "Claude", switchable: true, available: true }],
  },
  tabs: ["petvity", "loki"].map((tab) => ({
    tab,
    dir: `/home/u/dev/${tab}`,
    agentPref: "claude",
    projectName: tab,
    projectId: null,
    liveAgents: ["claude"],
  })),
  launchable: [],
  startable: [],
};

const SUMMARY =
  "This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation. Analysis: the owner asked for a terminal page.";

function scenarios(now: string) {
  const asked = [
    { id: "u1", kind: "user", at: now, text: "Make the terminal page one experience." },
    {
      id: "t1",
      kind: "tool",
      at: now,
      name: "Bash",
      summary: "pnpm test",
      status: "done",
      result: "ok",
    },
    { id: "c1", kind: "user", at: now, text: SUMMARY, compacted: true },
    {
      id: "a1",
      kind: "assistant",
      at: now,
      text: "Pushed the fix.\n\nShould I also open the pull request?",
    },
  ];
  const live = { connected: true, received: true, sessionId: "s" };
  return {
    asking: { transcript: { items: asked, ...live }, statuses: { petvity: "idle" } },
    working: {
      transcript: {
        items: [
          ...asked,
          { id: "u2", kind: "user", at: now, text: "Yes, open it." },
          {
            id: "t2",
            kind: "tool",
            at: now,
            name: "Bash",
            summary: "gh pr create",
            status: "running",
            result: null,
          },
        ],
        ...live,
      },
      statuses: { petvity: "working" },
    },
  };
}

const primary = (page: Page) =>
  page.locator(".ui-session-box .ck-submit > .ck-send").last().getAttribute("aria-label");

async function main() {
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
  const from = path.resolve("src/app/globals.css");
  const styles = await postcss([tailwind()]).process(fs.readFileSync(from, "utf8"), { from });
  const names = Object.keys(MODULES)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))
    .join("|");
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{TerminalPageClient}from'./src/components/terminal/TerminalPageClient';import{FleetSurfaceGuide}from'./src/components/shell/FleetSurfaceGuide';
      const root=createRoot(document.getElementById('app'));
      window.mount=(f)=>{window.fixture=f;root.render(<div className="app-shell-frame flex h-screen bg-surface-page text-text-primary"><div className="app-main-column"><div className="ui-app-topbar" style={{height:48}}>Loki</div><FleetSurfaceGuide/><main className="app-main"><div data-fc-place="tab" className="app-page app-page-terminal app-viewport-pane flex flex-col gap-2"><TerminalPageClient key={f.key} local={false}/></div></main></div></div>)};window.written=[];`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "fixtures",
        setup(b) {
          b.onResolve({ filter: new RegExp(`^(?:${names})$`) }, (a) => ({
            path: a.path,
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
            loader: "js",
            contents: MODULES[a.path]!,
          }));
        },
      },
    ],
  });

  let browser;
  try {
    browser = await chromium.launch({ args: ["--no-sandbox"] });
  } catch (error) {
    if (process.env.CI) throw error;
    console.log("↷ terminal page skipped: Chromium unavailable; CI runs it");
    return;
  }
  const shots = ".tmp/terminal-page";
  fs.mkdirSync(shots, { recursive: true });
  const errors: string[] = [];
  try {
    for (const theme of ["dark", "light"] as const) {
      for (const [width, height] of [
        [390, 844],
        [768, 900],
        [1024, 768],
        [1440, 900],
      ] as const) {
        const at = `${theme} ${width}px`;
        const page = await browser.newPage({ viewport: { width, height } });
        page.on("pageerror", (e) => errors.push(`${at}: ${e.message}`));
        await page.route("**/*", (route) => {
          const url = route.request().url();
          if (url.includes("/api/terminal/context"))
            return route.fulfill({
              contentType: "application/json",
              body: JSON.stringify(CONTEXT),
            });
          if (url.includes("/api/"))
            return route.fulfill({ contentType: "application/json", body: "{}" });
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html class="${theme}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles.css}html,body{height:100%;font-family:system-ui,sans-serif!important}</style></head><body><div id="app" style="height:100%"></div></body></html>`,
          });
        });
        await page.goto("http://terminal.fixture/terminal");
        await page.evaluate((railKey) => {
          Object.assign(window, { process: { env: { NODE_ENV: "production" } } });
          // The page's own streams (the session list) are stubbed above; any
          // other EventSource opens nothing.
          (window as unknown as { EventSource: unknown }).EventSource = class {
            addEventListener() {}
            close() {}
          };
          // The Loki rail beside the session (lg+) asks its own routes; it is
          // not what this test is about, so it starts closed.
          localStorage.setItem(railKey, "0");
        }, RAIL_KEY);
        await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
        const now = new Date().toISOString();
        const sc = scenarios(now);
        const mount = (name: keyof typeof sc, view: "chat" | "terminal") =>
          page.evaluate(
            ([f, v, key]) =>
              (window as unknown as { mount: (x: unknown) => void }).mount({
                ...(f as object),
                key,
                search: `project=petvity&view=${v}`,
              }),
            [sc[name], view, `${name}:${view}`] as const,
          );

        // ── The agent asked a question, read as a conversation ────────────────
        await mount("asking", "chat");
        await page.getByText("Should I also open the pull request?").first().waitFor();
        assert.equal(
          await page.getByRole("navigation", { name: "Project workspace views" }).count(),
          0,
          `${at}: no second navigation over the session`,
        );
        assert.equal(await page.locator("textarea").count(), 1, `${at}: one box`);
        assert.equal(
          await primary(page),
          "Reply",
          `${at}: the agent asks, so the button says Reply`,
        );
        assert.ok(
          await page.getByText("Earlier conversation summarised").isVisible(),
          `${at}: the compaction is one line`,
        );
        assert.equal(
          await page.getByText(/This session is being continued/).isVisible(),
          false,
          `${at}: its summary is folded, not a wall`,
        );
        assert.equal(
          await page.getByText("No recent update from the agent").count(),
          0,
          `${at}: an answered session is not a stalled one`,
        );
        await page.screenshot({ path: `${shots}/${theme}-${width}-chat-asking.png` });

        // A draft survives Chat → Terminal: the box is one instance.
        await page.locator("textarea").fill("Yes, and add a test");
        assert.equal(await primary(page), "Reply", `${at}: Reply with words in the box`);
        // The phone's header and the desktop toolbar both hold the switch;
        // one of them is hidden at any width.
        await page
          .locator('[role="group"][aria-label="Show this session as"]:visible')
          .getByRole("button", { name: "Terminal" })
          .click();
        await page.locator(".xterm-screen").waitFor();
        assert.equal(await page.locator("textarea").count(), 1, `${at}: still one box`);
        assert.equal(
          await page.locator("textarea").inputValue(),
          "Yes, and add a test",
          `${at}: the draft is still there after switching views`,
        );
        assert.equal(await primary(page), "Reply", `${at}: the button reads the same state`);
        // The terminal is the page, not a pane in it.
        const pane = await page
          .locator(".ui-term-host")
          .first()
          .evaluate((e) => Math.round(e.getBoundingClientRect().height));
        assert.ok(
          pane >= height * 0.5,
          `${at}: the terminal gets at least half the screen (${pane}px of ${height}px)`,
        );
        await page.screenshot({ path: `${shots}/${theme}-${width}-terminal-asking.png` });

        // ── The agent is working ─────────────────────────────────────────────
        for (const view of ["chat", "terminal"] as const) {
          await mount("working", view);
          await page.locator(".ui-session-box").waitFor();
          await page.waitForFunction(
            () =>
              document
                .querySelector(".ui-session-box .ck-submit > .ck-send:last-child")
                ?.getAttribute("aria-label") === "Stop",
          );
          assert.equal(await primary(page), "Stop", `${at} ${view}: working, empty box: Stop`);
          assert.match(
            (await page.locator("textarea").getAttribute("placeholder")) ?? "",
            /^Queue a message for /,
            `${at} ${view}: the box says a message will be queued`,
          );
          await page.locator("textarea").fill("also bump the version");
          assert.equal(await primary(page), "Send", `${at} ${view}: words typed mid-turn: Send`);
          await page.screenshot({ path: `${shots}/${theme}-${width}-${view}-working.png` });
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("✓ terminal-page-browser: one box, one button, the session given the screen");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
