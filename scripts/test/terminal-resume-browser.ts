/**
 * Terminal with nothing open, walked on a 390px phone (2026-10-19): "Where is
 * my session?" Your projects, each one tap from Resume — the request asks the
 * builder to continue the last conversation — instead of a form with two
 * dropdowns.
 *
 * Run: npx tsx scripts/test/terminal-resume-browser.ts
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
      contents: `import React from 'react';import{createRoot}from'react-dom/client';
        import{TerminalResume}from'./src/components/terminal/TerminalResume';
        const root=createRoot(document.getElementById('app'));
        window.mount=()=>root.render(<main className="app-page"><TerminalResume projects={[{name:'loki',dir:'/d/loki',agentPref:null},{name:'Bitbaum',dir:'/d/bitbaum',agentPref:null},{name:'petvity',dir:'/d/petvity',agentPref:'grok'}]}
              agents={[{id:'claude',label:'Claude'},{id:'grok',label:'Grok'}]} defaultAgent="claude"
              activeProject="Bitbaum" channel="cloud" openTabs={[]} onStarted={t=>{window.started=t}} onAllProjects={()=>{window.all=true}}/></main>);`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "fixtures",
        setup(b) {
          b.onResolve({ filter: /^(?:next\/navigation|@\/hooks\/use-fleet-project)$/ }, (a) => ({
            path: a.path,
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
            loader: "js",
            contents: a.path.includes("use-fleet-project")
              ? "export const useFleetProject=()=>'loki'"
              : "export const usePathname=()=>'/terminal';export const useRouter=()=>({push(u){window.pushed=u},replace(){},refresh(){}});export const useSearchParams=()=>new URLSearchParams();",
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
    console.log("↷ terminal-resume skipped: Chromium unavailable; CI runs it");
    return;
  }
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 780 },
      isMobile: true,
      hasTouch: true,
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const launches: unknown[] = [];
    await page.route("**/*", async (r) => {
      if (r.request().url().includes("/api/agent/launch")) {
        launches.push(JSON.parse(r.request().postData() ?? "{}"));
        return r.fulfill({ contentType: "application/json", body: '{"ok":true}' });
      }
      return r.fulfill(
        r.request().url().includes("/api/")
          ? { contentType: "application/json", body: "{}" }
          : {
              contentType: "text/html",
              body: `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles.css}html,body{font-family:system-ui,sans-serif!important}</style><div id="app"></div>`,
            },
      );
    });
    await page.goto("http://terminal.fixture/terminal");
    await page.evaluate(() =>
      Object.assign(window, { process: { env: { NODE_ENV: "production" } } }),
    );
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    fs.mkdirSync(".tmp/terminal", { recursive: true });
    await page.evaluate(() => (window as unknown as { mount: () => void }).mount());
    await page.getByRole("button", { name: "Resume Bitbaum" }).waitFor();
    assert.equal(await page.locator("select").count(), 0, "no dropdowns");
    const rows = await page.getByRole("list", { name: "Your projects" }).getByRole("button").all();
    assert.match(
      (await rows[0]!.textContent()) ?? "",
      /^Bitbaum/,
      "the project in scope comes first",
    );
    assert.ok(
      await page.getByRole("button", { name: "Start petvity" }).isVisible(),
      "an agent with no conversation to reopen says Start",
    );
    await page.screenshot({ path: ".tmp/terminal/resume-390.png" });
    await page.getByRole("button", { name: "Resume Bitbaum" }).click();
    await page.getByRole("status").getByText("Opening Bitbaum").waitFor();
    // "Opening" is set before the launch request leaves the page. On a busy
    // runner the status can show while the request is still in flight.
    const launchDeadline = Date.now() + 5_000;
    while (launches.length < 1 && Date.now() < launchDeadline) {
      await page.waitForTimeout(50);
    }
    assert.equal(launches.length, 1);
    const sent = launches[0] as Record<string, unknown>;
    assert.equal(sent.resume, true, "Resume asks the builder to continue the last conversation");
    assert.equal(sent.agent, "claude");
    assert.equal(sent.dir, "/d/bitbaum");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
      "nothing scrolls sideways",
    );
    assert.deepEqual(errors, []);
    console.log("✓ terminal-resume: Resume, not a form");
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error("✗ terminal-resume:", e instanceof Error ? e.message : e);
  process.exit(1);
});
