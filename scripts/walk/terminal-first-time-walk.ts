/**
 * The Terminal as a first-time user and as the owner meet it, at a phone
 * (390×844) and a laptop (1280×800), one screenshot per step.
 *
 * The real page component (TerminalPageClient → TerminalSurface and
 * everything under it) runs in Chromium with the page's real CSS. The server
 * is replaced by fixture answers for the endpoints the page reads, one set per
 * scenario, so each state the QA walk of 6 Dec 2026 found can be reached
 * without a database or a builder: a gated cloud, an offline computer, a first
 * visit with no project, the owner with projects and nothing open, and the
 * owner with two live sessions.
 *
 *   npx tsx scripts/walk/terminal-first-time-walk.ts [out-dir]
 *
 * Not part of the unit suite: it writes pictures for a person to look at
 * (default .tmp/terminal-walk/), and prints what it measured (tap targets,
 * sideways overflow, the words on screen) so the notes can quote it.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";
import tailwind from "@tailwindcss/postcss";
import { buildPanel } from "../../src/lib/agents/provider-auth";
import type { ProviderInventoryEntry } from "../../src/lib/agents/provider-inventory";

export type Scenario = {
  name: string;
  cloudAllowed: boolean;
  presence: { cloud: boolean; local: boolean };
  cloudTabs: string[] | { unavailable: string };
  localTabs: string[];
  projects: { name: string; dir: string; agentPref: string | null }[];
  agents: boolean;
  /** The owner gets the machine's own Claude Code; anyone else is refused (403). */
  home: "open" | "refused";
};

const AGENTS = [
  { id: "claude", label: "Claude", switchable: true },
  { id: "codex", label: "Codex", switchable: true },
];
const GATED =
  "The cloud computer is for invited accounts during the beta. Your own computer works too, with the free Loki Desktop app.";
const OWNER_PROJECTS = [
  { name: "orangecat", dir: "/home/ubuntu/dev/orangecat", agentPref: "claude" },
  { name: "heidi", dir: "/home/ubuntu/dev/heidi", agentPref: null },
  { name: "loki", dir: "/home/ubuntu/dev/loki", agentPref: "claude" },
];

export const SCENARIOS: Record<string, Scenario> = {
  firstTime: {
    name: "first-time user, cloud is invite-only",
    cloudAllowed: false,
    presence: { cloud: false, local: false },
    cloudTabs: { unavailable: GATED },
    localTabs: [],
    projects: [],
    agents: true,
    home: "refused",
  },
  firstTimeOnline: {
    name: "first-time user, Loki Desktop connected, no project yet",
    cloudAllowed: false,
    presence: { cloud: false, local: true },
    cloudTabs: { unavailable: GATED },
    localTabs: [],
    projects: [],
    agents: true,
    home: "refused",
  },
  customerIdle: {
    name: "invited customer, cloud online, nothing open",
    cloudAllowed: true,
    presence: { cloud: true, local: false },
    cloudTabs: [],
    localTabs: [],
    projects: OWNER_PROJECTS,
    agents: true,
    home: "refused",
  },
  ownerHome: {
    name: "owner, cloud online, lands on the machine's Claude Code",
    cloudAllowed: true,
    presence: { cloud: true, local: false },
    cloudTabs: ["loki-home"],
    localTabs: [],
    projects: OWNER_PROJECTS,
    agents: true,
    home: "open",
  },
  ownerLive: {
    name: "owner, two sessions open",
    cloudAllowed: true,
    presence: { cloud: true, local: false },
    cloudTabs: ["orangecat", "heidi"],
    localTabs: [],
    projects: OWNER_PROJECTS,
    agents: true,
    home: "open",
  },
};

const SCREEN = [
  "\x1b[38;5;208m✻\x1b[0m Welcome to Claude Code",
  "",
  "  /help for help, /status for your current setup",
  "",
  "  cwd: /home/ubuntu/dev/orangecat",
  "",
  "> fix the checkout button on the pricing page",
  "",
  "\x1b[38;5;208m●\x1b[0m I'll look at the pricing page's checkout button first.",
  "",
  "\x1b[38;5;208m●\x1b[0m Read(src/app/pricing/page.tsx)",
  "  ⎿  Read 142 lines",
  "",
  "\x1b[38;5;208m●\x1b[0m The button posts to /api/checkout without the plan id.",
  "  Fixing it now.",
  "",
  "\x1b[2m✳ Thinking… (esc to interrupt)\x1b[0m",
].join("\r\n");

function sessionIndex(s: Scenario) {
  const tabs = (Array.isArray(s.cloudTabs) ? s.cloudTabs : []).filter((t) => t !== "loki-home");
  const now = new Date().toISOString();
  return tabs.map((tab, i) => ({
    id: `cloud:${tab}`,
    tab,
    projectKey: tab,
    machine: "cloud",
    folder: `/home/ubuntu/dev/${tab}`,
    provider: "claude",
    origin: "loki",
    liveness: "live_pty",
    state: i === 0 ? "working" : "waiting",
    waitingReason: i === 0 ? null : "question",
    title: i === 0 ? "checkout button on pricing" : "verb drills",
    model: "Opus 5.5",
    runId: null,
    sessionId: null,
    lastActivityAt: now,
    lastOutputAt: now,
    children: null,
    heavyLockSince: null,
    heavyLockWaitSince: null,
    keptOpen: null,
    providerAuth: "signed in",
    openUrl: `/terminal?project=${tab}`,
  }));
}

export function answer(s: Scenario, url: URL): { status?: number; body: unknown; sse?: string } {
  const p = url.pathname;
  const channel = url.searchParams.get("channel");
  if (p === "/api/builder/presence")
    return {
      body: {
        runnerConnected: s.presence.cloud || s.presence.local,
        runtimeAvailable: false,
        builderPresence: { ...s.presence, any: s.presence.cloud || s.presence.local },
        cloudBuilderAllowed: s.cloudAllowed,
        cloudScope: s.cloudAllowed ? "fleet" : "none",
      },
    };
  if (p === "/api/control/open-tabs") {
    const tabs = channel === "local" ? s.localTabs : s.cloudTabs;
    return Array.isArray(tabs)
      ? { body: { tabs } }
      : { body: { tabs: [], unavailable: { code: "cloud-private", message: tabs.unavailable } } };
  }
  if (p === "/api/terminal/context") {
    const tabs = channel === "local" ? s.localTabs : Array.isArray(s.cloudTabs) ? s.cloudTabs : [];
    return {
      body: {
        agents: { defaultAgent: "claude", agents: s.agents ? AGENTS : [] },
        tabs: tabs.map((tab) => ({
          tab,
          dir: `/home/ubuntu/dev/${tab}`,
          agentPref: "claude",
          projectName: tab,
          projectId: null,
          liveAgents: ["claude"],
        })),
        launchable: s.projects,
        startable: s.projects.map((x) => ({ name: x.name, agentPref: x.agentPref })),
      },
    };
  }
  if (p === "/api/control/session-index") return { body: { sessions: sessionIndex(s) } };
  if (p === "/api/shell/status") return { body: { allowed: false, unlocked: false } };
  if (p === "/api/control/peek-stream")
    return {
      body: null,
      sse: `event: ready\ndata: {}\n\nevent: frame\ndata: ${JSON.stringify({ frame: SCREEN })}\n\n`,
    };
  if (p === "/api/terminal/home") {
    if (s.home === "refused") return { status: 403, body: { error: "Not yours" } };
    return url.searchParams.get("command")
      ? { body: { state: "open", mux: "zellij", attach: "zellij attach loki-home" } }
      : { body: { commandId: "c-1" } };
  }
  if (p === "/api/terminal/run") return { body: { ok: true, view: null } };
  if (p === "/api/control/providers/auth") {
    const claude = {
      id: "claude",
      label: "Claude",
      kind: "cli",
      installed: true,
      path: "/usr/local/bin/claude",
      version: "2.1",
      auth: "login",
      authVia: "~/.claude/.credentials.json",
      probe: null,
      healthy: true,
    } as unknown as ProviderInventoryEntry;
    const on = s.presence.cloud || s.presence.local;
    return { body: { runners: on ? [{ channel: "cloud", rows: buildPanel([claude]) }] : [] } };
  }
  return { body: {} };
}

export type Measure = { text: string; small: string[]; overflow: boolean };

export async function measure(page: Page): Promise<Measure> {
  return page.evaluate(() => {
    const small: string[] = [];
    for (const el of Array.from(document.querySelectorAll("button, a, select"))) {
      const r = (el as HTMLElement).getBoundingClientRect();
      const style = getComputedStyle(el as HTMLElement);
      if (!r.width || !r.height || style.visibility === "hidden") continue;
      // A row's hit area is the whole row (.ui-listrow-hit stretches over
      // it); a .ui-tap-overlay grows its own on touch. Measure the row.
      const row = (el as HTMLElement).closest(".ui-listrow, .ui-term-sheet-row");
      const h =
        row && (el as HTMLElement).matches(".ui-listrow-hit, .ui-listrow-hit *, button")
          ? Math.max(r.height, row.getBoundingClientRect().height)
          : (el as HTMLElement).matches(".ui-tap-overlay") &&
              matchMedia("(pointer: coarse)").matches
            ? 44
            : r.height;
      if (h < 44) {
        const name =
          (el as HTMLElement).getAttribute("aria-label") ||
          (el as HTMLElement).innerText.trim().split("\n")[0] ||
          el.tagName;
        small.push(`${name.slice(0, 40)} ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    const main = (document.getElementById("app") ??
      document.querySelector("main") ??
      document.body) as HTMLElement;
    return {
      text: main.innerText
        .replace(/\n{2,}/g, "\n")
        .trim()
        .slice(0, 900),
      small,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
}

/** The Terminal page, bundled with the app's real CSS, for a fixture walk. */
export async function bundleTerminalPage(): Promise<{ js: string; html: string }> {
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss") as (
    plugins: unknown[],
  ) => { process(css: string, options: { from: string }): Promise<{ css: string }> };
  const from = path.resolve("src/app/globals.css");
  const styles = await postcss([tailwind()]).process(fs.readFileSync(from, "utf8"), { from });
  const xtermCss = fs.readFileSync(require.resolve("@xterm/xterm/css/xterm.css"), "utf8");
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `import React from 'react';import{createRoot}from'react-dom/client';
        import{TerminalPageClient}from'./src/components/terminal/TerminalPageClient';
        function Frame(){
          return <div className="ui-walk-frame" style={{height:'100dvh',display:'flex',flexDirection:'column'}}>
            <div className="hidden md:block"><div style={{height:64,display:'flex',alignItems:'center',padding:'0 24px',borderBottom:'1px solid var(--color-border-subtle)'}}>
              <span className="text-sm text-text-muted">Loki · Terminal (the app's top bar and rail are not drawn in this walk)</span></div></div>
            <div className="md:hidden"><div style={{height:56,display:'flex',alignItems:'center',padding:'0 20px',borderBottom:'1px solid var(--color-border-subtle)'}}>
              <span className="text-lg font-semibold text-text-primary">Terminal</span></div></div>
            <div data-fc-place="tab" className="app-page ui-term-page app-viewport-pane flex flex-1 min-h-0 flex-col gap-2">
              <TerminalPageClient local={false}/>
            </div>
          </div>;
        }
        createRoot(document.getElementById('app')).render(<Frame/>);`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "next-fixture",
        setup(b) {
          b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({
            path: a.path,
            namespace: "fixture",
          }));
          b.onLoad({ filter: /^next\/navigation$/, namespace: "fixture" }, () => ({
            loader: "js",
            resolveDir: process.cwd(),
            contents:
              "export const useRouter=()=>({push(){},replace(){},refresh(){},back(){},prefetch(){}});export const useSearchParams=()=>new URLSearchParams(location.search);export const usePathname=()=>'/terminal';export const redirect=()=>{};export const notFound=()=>{};",
          }));
          b.onLoad({ filter: /^next\/link$/, namespace: "fixture" }, () => ({
            loader: "jsx",
            resolveDir: process.cwd(),
            contents:
              "import React from 'react';export default function Link({href,prefetch,replace,scroll,...p}){return <a href={typeof href==='string'?href:'#'} {...p}/>}",
          }));
        },
      },
    ],
  });
  const js = bundle.outputFiles[0].text;
  const html = `<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${styles.css}${xtermCss}html,body{margin:0;background:var(--color-surface-page);font-family:system-ui,sans-serif}</style></head><body><div id="app"></div></body></html>`;
  return { js, html };
}

async function main() {
  const out = path.resolve(process.argv[2] ?? ".tmp/terminal-walk");
  fs.mkdirSync(out, { recursive: true });
  const { js, html } = await bundleTerminalPage();
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const report: string[] = [];
  let step = 0;
  try {
    for (const [vw, vh, mobile] of [
      [390, 844, true],
      [1280, 800, false],
    ] as const) {
      step = 0;
      const ctx = await browser.newContext({
        viewport: { width: vw, height: vh },
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: mobile ? 2 : 1,
      });
      let scenario = SCENARIOS.firstTime;
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) =>
        errors.push(`${e.message} @ ${(e.stack ?? "").split("\n").slice(1, 4).join(" < ")}`),
      );
      await page.addInitScript(() => {
        (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "production" } };
        // A Terminal visited before remembers its builder; a first visit does not.
        localStorage.clear();
      });
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith("/api/")) {
          if (process.env.WALK_DEBUG)
            console.log("api", route.request().method(), url.pathname + url.search);
          const a = answer(scenario, url);
          if (a.sse)
            return route.fulfill({ status: 200, contentType: "text/event-stream", body: a.sse });
          return route.fulfill({
            status: a.status ?? 200,
            contentType: "application/json",
            body: JSON.stringify(a.body),
          });
        }
        return route.fulfill({ contentType: "text/html", body: html });
      });
      const open = async (s: Scenario, query = "") => {
        scenario = s;
        await page.goto(`http://walk.fixture/terminal${query}`);
        await page.addScriptTag({ content: js });
        await page.waitForTimeout(1200);
        if (errors.length) console.log(`page errors (${s.name}):`, errors.splice(0).join(" | "));
      };
      const shot = async (label: string) => {
        step += 1;
        const file = `${vw}-${String(step).padStart(2, "0")}-${label}.png`;
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(out, file) });
        const m = await measure(page);
        report.push(
          `## ${vw} · ${String(step).padStart(2, "0")} ${label} (${scenario.name})`,
          `file: ${file}`,
          `overflow: ${m.overflow}`,
          `under 44px: ${m.small.length ? m.small.join("; ") : "none"}`,
          "text:",
          ...m.text.split("\n").map((l) => `  ${l}`),
          "",
        );
      };
      const click = async (name: string | RegExp, role: "button" | "link" = "button") => {
        const target = page.getByRole(role, { name }).first();
        if (!(await target.count())) {
          report.push(`!! ${vw}: no ${role} named ${String(name)} on screen`, "");
          return false;
        }
        await target.click();
        await page.waitForTimeout(700);
        return true;
      };

      // 1. A first visit: the cloud is invite-only for this account.
      await open(SCENARIOS.firstTime);
      await shot("first-visit-cloud-invite-only");
      // 2. The one way on: use this computer.
      await click("Use this computer");
      await shot("your-computer-not-connected");
      // 3. Loki Desktop connected, but no project yet.
      await open(SCENARIOS.firstTimeOnline, "?source=machine");
      await shot("your-computer-no-project-yet");
      // 4. An invited customer, cloud online, nothing open.
      await open(SCENARIOS.customerIdle);
      await shot("customer-nothing-open");
      // 5. The session list, from the toolbar.
      // 5. The owner opens /terminal: the machine's own Claude Code.
      await open(SCENARIOS.ownerHome);
      await shot("owner-lands-on-claude-code");
      // 6. Two sessions live, the first on screen.
      await open(SCENARIOS.ownerLive, "?project=orangecat&view=terminal");
      await shot("owner-session-open");
      // Every session, from the toolbar's list chip ("1 asking you").
      if (!mobile && (await click(/asking you|open/i))) {
        await shot("owner-session-list");
        await page.keyboard.press("Escape");
      }
      if (mobile) {
        // 7. The name opens every session; switch to the other one.
        const name = page.locator(".ui-term-mhead-btn").first();
        if (!(await name.count())) report.push(`!! ${vw}: no session header on screen`, "");
        else await name.click();
        await page.waitForTimeout(500);
        await shot("phone-sessions-sheet");
        await click(/^heidi/i);
        await shot("phone-switched-session");
        // 8. A new session from the sheet.
        if (await page.locator(".ui-term-mhead-btn").count())
          await page.locator(".ui-term-mhead-btn").first().click();
        await page.waitForTimeout(400);
        if (await click("New session")) await shot("phone-new-session");
      } else {
        // 7. Switch tabs.
        const second = page.locator(".ui-term-tab").nth(1);
        if (await second.count()) {
          await second.click();
          await page.waitForTimeout(600);
          await shot("desktop-switched-tab");
        } else report.push(`!! ${vw}: fewer than two tabs on screen`, "");
        // 8. "+" opens the start form under the strip.
        if (await click("Start an agent session")) await shot("desktop-plus-opens-form");
        await click("Close");
        // 9. Close a tab: the × asks once, then ends it.
        const close = page.locator(".ui-term-tab-close").first();
        if (await close.count()) {
          await close.click({ force: true });
          await page.waitForTimeout(400);
          await shot("desktop-close-asks");
        }
      }
      // Chat view of the open session.
      await open(SCENARIOS.ownerLive, "?project=orangecat&view=chat");
      await shot("owner-chat-view");
      if (errors.length) report.push(`!! ${vw} page errors:`, ...errors.map((e) => `  ${e}`), "");
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(out, "walk-measure.md"), report.join("\n"));
  console.log(
    `walk: ${fs.readdirSync(out).filter((f) => f.endsWith(".png")).length} shots in ${out}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
