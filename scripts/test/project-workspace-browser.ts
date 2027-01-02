import { projectSiteView } from "../../src/lib/project-site";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "playwright";

async function main() {
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss") as (
    p: unknown[],
  ) => { process(css: string, options: { from: string }): Promise<{ css: string }> };
  const from = path.resolve("src/app/globals.css");
  const styles = await postcss([tailwind()]).process(fs.readFileSync(from, "utf8"), { from });
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import {ProjectWorkspaceView} from './src/components/projects/ProjectWorkspaceView';
      import {ProjectSharePanel} from './src/components/projects/ProjectSharePanel';
      import {MobileNav} from './src/components/shell/MobileNav';
      const id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      const query=new URLSearchParams(location.search); const shared=query.has('shared'); const role=query.get('role')||'viewer';
      const name=query.has('long')?'A project with a genuinely long name that must wrap on a phone':'Loki';
      const attrs={status:'production',mission:'Help people build useful software.',problem:'Working on software is fragmented.',solution:'One workspace from idea to working result.',customers:'People building projects.',next_step:'Simplify the first screen and make progress easy to follow.'};
      const dossier={detail:{project:{id,name,description:'Life OS + AI agent fleet command center — the capability layer of the two-product system. '+ 'A long project brief belongs with its story, rather than taking over every page. '.repeat(12),gitUrl:'https://github.com/bitbaum/loki'},attrs,attrMeta:{},linkedGoals:[],linkedJobs:[],resources:[],devLog:[],relations:[]},ownerId:'owner',readonly:shared,viewerRole:shared?role:'owner',canEditFeedback:!shared,state:null,activity:[],outcomes:[],runs:[{id:'run-1',startedAt:new Date(Date.now()-30000),finishedAt:null,state:'running',outcome:null,payload:{},intent:'custom'},{id:'run-2',adapter:'grok',startedAt:new Date('2026-12-09T10:00:00Z'),finishedAt:new Date('2026-12-09T10:30:00Z'),state:'closed',outcome:'success',summary:{done:'Added the Site tab.'},payload:{},intent:'custom'}],userProject:{id:'catalog',name:'loki',gitUrl:'https://github.com/bitbaum/loki',liveUrl:'https://loki.orangecat.ch',codeCustody:'loki',isActive:true,listedPublicly:true},orangecatLinks:[],orangecatFunding:null,commits:[{sha:'c1',message:'feat(inbox): one count for the Inbox\\n\\nCo-Authored-By: Claude <noreply@anthropic.com>',author:'Cato',atMs:Date.parse('2026-12-10T09:00:00Z')},{sha:'c2',message:'chore: bump the desktop version',author:'Cato',atMs:Date.parse('2026-12-08T09:00:00Z')}],builtAtMs:Date.now()};
      createRoot(document.getElementById('app')).render(<div className="app-shell-frame flex min-h-screen bg-surface-page text-text-primary"><div className="app-main-column"><div className="ui-app-topbar" aria-hidden="true"></div><main className="app-main"><ProjectWorkspaceView dossier={dossier} shareAction={<ProjectSharePanel projectId={id} initialShare={null}/>}/></main></div><MobileNav/></div>);`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "server-boundary-fixture",
        setup(b) {
          b.onResolve({ filter: /^(?:os|path|node:fs|node:path)$/ }, (a) => ({
            path: a.path,
            namespace: "node-fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "node-fixture" }, () => ({
            loader: "js",
            contents:
              "export const join=(...parts)=>parts.join('/'); export const readFileSync=()=>''; export const homedir=()=>'/tmp'; export default {join};",
          }));
          b.onResolve({ filter: /^next\/navigation$/ }, () => ({
            path: "navigation",
            namespace: "fixture",
          }));
          b.onResolve(
            { filter: /^(?:@\/lib\/register\/apps-conf|@\/lib\/site-cd-local)$/ },
            (a) => ({ path: a.path, namespace: "fixture" }),
          );
          b.onResolve(
            {
              filter:
                /^(?:@\/components\/packages\/ProjectBuiltFrom|\.\/ProjectPlannedKits|\.\/KitPlanPreview)$/,
            },
            (a) => ({ path: a.path, namespace: "fixture" }),
          );
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
            loader: "js",
            contents:
              a.path === "navigation"
                ? "export const useRouter=()=>({push(){},replace(){},refresh(){},prefetch(){}}); export const usePathname=()=>'/projects/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'; export const useSearchParams=()=>new URLSearchParams(location.search);"
                : a.path.includes("apps-conf")
                  ? "export const readAppsConf=()=>[];"
                  : a.path.includes("site-cd-local")
                    ? "export const studioRepoRoot=()=>'/tmp';"
                    : "export const ProjectBuiltFrom=()=>null; export const ProjectPlannedKits=()=>null; export const KitPlanPreview=()=>null;",
          }));
        },
      },
    ],
  });
  const out = path.resolve(".tmp/project-workspace");
  // What the Site tab is given: the real rules over a fixture walk.
  const SITE = projectSiteView({
    timeZone: "Europe/Zurich",
    liveUrl: "https://loki.orangecat.ch/",
    review: {
      id: "r1",
      status: "finished",
      updatedAt: "2026-12-10T20:40:00Z",
      coverage: [
        { url: "https://loki.orangecat.ch/", width: 1280, result: "visited", detail: "" },
        { url: "https://loki.orangecat.ch/why", width: 390, result: "failed", detail: "timed out" },
        { url: "https://loki.orangecat.ch/roadmap", width: 1280, result: "visited", detail: "" },
      ],
      findings: [
        { id: "f1", title: "Small text on the roadmap", category: "visual", fixRequestedAt: null },
        {
          id: "f2",
          title: "Footer link goes to an old page",
          category: "functional",
          fixRequestedAt: "2026-12-10T20:50:00Z",
        },
      ],
    },
  });
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    for (const width of [320, 390, 768, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(() => {
        (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "production" } };
      });
      const asked: Array<{ text: string }> = [];
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/ask") && route.request().method() === "POST") {
          asked.push(route.request().postDataJSON());
          return route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              building: true,
              say: "Loki is building it now. You will see it on loki.orangecat.ch when it is live, and George is told.",
              followPath: "/feedback/ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee/watch-fix",
            }),
          });
        }
        if (/\/api\/v1\/projects\/[^/]+\/site$/.test(url.pathname))
          return route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ ok: true, site: SITE }),
          });
        if (url.pathname === "/api/compute/analysis")
          return route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              projects: [],
              selected: "catalog",
              report: null,
              waits: ["one", "two", "three", "four"].map((n) => ({
                id: `finding-${n}`,
                headline: `Finding ${n}`,
                detail: "Why.",
                fix: "Do less.",
                lostSeconds: 600,
                changes: [],
              })),
              reason: null,
              action: null,
            }),
          });
        if (url.pathname.startsWith("/api/projects/") && route.request().method() === "PATCH")
          return route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "Simulated failed save" }),
          });
        if (url.pathname.startsWith("/api/"))
          return route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              members: [],
              invitations: [],
              items: [],
              feedback: [],
              reports: [],
              events: [],
              goals: [],
              prompts: [],
              linked: false,
            }),
          });
        return route.fulfill({
          contentType: "text/html",
          body: `<style>${styles.css}html,body{font-family:system-ui,sans-serif!important}</style><div id="app"></div>`,
        });
      });
      const mount = async (query = "") => {
        await page.goto(
          "http://workspace.fixture/projects/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" + query,
        );
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        await page.getByRole("heading", { level: 1 }).waitFor();
      };
      await mount();
      assert.equal(
        await page.getByRole("navigation", { name: "Project workspace views" }).count(),
        0,
        "no competing workspace strip",
      );
      assert.equal(
        await page.getByRole("heading", { name: "Queued, starts by itself" }).count(),
        1,
      );
      assert.equal(
        await page.getByRole("link", { name: "Ask Loki" }).getAttribute("href"),
        "/loki?project=loki",
      );
      assert.equal(
        await page.getByRole("link", { name: "Open the site", exact: true }).count(),
        1,
        "the live site is Overview's first row, not a third header button",
      );
      assert.equal(await page.locator('main [data-fc-place="tab"]').count(), 1);
      assert.equal(await page.getByText("STAGE", { exact: true }).isVisible(), false);
      assert.equal(
        await page.getByRole("heading", { name: "Agent and repository" }).isVisible(),
        false,
        "no second runtime card on Overview",
      );
      const statusBox = await page.locator(".ui-project-current-work").boundingBox();
      assert(
        statusBox && statusBox.y < 500,
        "current work is visible without scrolling past metadata",
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      // On a phone the sections are the same tabs as on a computer, in one
      // row that scrolls sideways, the current one marked (redesign PRD 4.1).
      const LABELS: Record<string, string> = {
        now: "Overview",
        prd: "PRD",
        sessions: "Sessions",
        site: "Site",
        feedback: "Feedback",
        share: "Share",
        settings: "Settings",
      };
      const sections = {
        pick: async (id: string) => {
          await page.getByRole("tab", { name: new RegExp(`^${LABELS[id]}`) }).click();
        },
        current: async () =>
          ((await page.getByRole("tab", { selected: true }).innerText()) ?? "")
            .replace(/\s*\d+$/, "")
            .trim(),
      };
      if (width === 320) {
        assert.deepEqual(
          (await page.getByRole("tab").allInnerTexts()).map((t) => t.replace(/\s*\d+$/, "").trim()),
          Object.values(LABELS),
          "every section is a tab on the phone, in the desktop order",
        );
        // The row scrolls; the page does not.
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        // A tab past the edge comes into view when it is chosen.
        await sections.pick("settings");
        const settingsTab = await page.getByRole("tab", { name: "Settings" }).boundingBox();
        assert.ok(
          settingsTab && settingsTab.x >= 0 && settingsTab.x + settingsTab.width <= 320 + 1,
          "the chosen tab is in view",
        );
        assert.ok(settingsTab && settingsTab.height >= 44, "a tab is a finger's size");
        // The story is a part of the Overview (redesign PRD 9C.3).
        await sections.pick("now");
        await page.getByRole("heading", { name: "Story", exact: true }).waitFor();
        await page.getByRole("heading", { name: "Goals", exact: true }).waitFor();
        // The changelog (PRD 9C.3): what was built, when, by which AI tool
        // where that is recorded; newest first; from commits and runs.
        await page.getByRole("heading", { name: "Changelog", exact: true }).waitFor();
        const changes = (await page.locator("#changelog").innerText()).replace(/\s+/g, " ");
        assert.match(
          changes,
          /10 Dec One count for the Inbox Claude Code 9 Dec Added the Site tab\. Grok Build 8 Dec Bump the desktop version/,
        );
        assert.equal(
          await page
            .locator("#changelog")
            .getByRole("link", { name: /Added the Site tab/ })
            .getAttribute("href"),
          "/projects/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/watch?run=run-2",
        );
        await page
          .locator("#changelog")
          .screenshot({ path: path.join(out, `${width}-changelog.png`) });
        await page.getByRole("button", { name: "Rename the project" }).click();
        await page
          .getByRole("textbox", { name: "Project name", exact: true })
          .fill("Renamed draft");
        await page.getByRole("textbox", { name: "Project name", exact: true }).press("Enter");
        await page.getByRole("alert").filter({ hasText: "That name was not saved" }).waitFor();
        assert.equal(
          await page.getByRole("textbox", { name: "Project name", exact: true }).inputValue(),
          "Renamed draft",
        );
        await page.getByRole("button", { name: "Cancel", exact: true }).click();
        await page.getByTitle("Edit description").click();
        const textarea = page.locator("#context textarea").first();
        await textarea.fill("Draft that must survive section changes.");
        await sections.pick("sessions");
        await page.getByRole("heading", { name: "What happened", exact: true }).waitFor();
        // What slows it down (R139): the worst three, and the way to the rest.
        const slow = page.locator("[data-slowdowns]");
        await slow.getByText("Finding one").waitFor();
        assert.equal(await slow.locator("[data-finding]").count(), 3);
        assert.equal(
          await slow.getByRole("link", { name: "All 4 on Compute" }).getAttribute("href"),
          "/compute/speed?project=catalog",
        );
        await sections.pick("now");
        assert.equal(await textarea.inputValue(), "Draft that must survive section changes.");
        await page.keyboard.press("Escape");
        // The Site tab: the address, the pages of the last walk and what was found.
        await sections.pick("site");
        const sitePanel = page.locator("#site");
        await sitePanel.getByText(SITE.headline).waitFor();
        assert.match(await sitePanel.innerText(), /loki\.orangecat\.ch/);
        assert.match(await sitePanel.innerText(), /\/why\s+Could not be opened: timed out/);
        assert.match(
          await sitePanel.innerText(),
          /Small text on the roadmap\s+How it looks · Waits for your decision/,
        );
        assert.equal(
          await sitePanel.getByRole("link", { name: "Walk through it" }).getAttribute("href"),
          "/projects/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/review",
        );
        await page.screenshot({ path: path.join(out, `${width}-site.png`) });
        // Share: who is in it, and what is public.
        await sections.pick("share");
        await page.getByRole("heading", { name: "What is public", exact: true }).waitFor();
        await page.screenshot({ path: path.join(out, `${width}-share.png`) });
        await page.keyboard.press("Escape");
        await sections.pick("settings");
        // Every action in a settings row is one shape: "Website", "Own
        // domain", "Share", "List publicly" were ghost text beside a bordered
        // "Open repository" and a bare pencil (owner, 2026-10-19).
        const readShapes = () =>
          page.evaluate(() =>
            [...document.querySelectorAll(".ui-setting-actions :is(a, button)")]
              .filter((e) => !e.closest("[role=dialog]") && e.getClientRects().length > 0)
              .map((e) => {
                const s = getComputedStyle(e);
                return {
                  label: (e.textContent ?? "").trim() || e.getAttribute("aria-label"),
                  h: Math.round(e.getBoundingClientRect().height),
                  border: s.borderTopWidth,
                  radius: s.borderTopLeftRadius,
                  size: s.fontSize,
                };
              }),
          );
        // The rows about what is public moved to Share with the redesign; they
        // are the same shape as the ones that stayed in Settings.
        const inSettings = await readShapes();
        await sections.pick("share");
        const shapes = [...inSettings, ...(await readShapes())];
        await sections.pick("settings");
        assert.ok(shapes.length >= 4, `settings actions found: ${JSON.stringify(shapes)}`);
        for (const key of ["h", "border", "radius", "size"] as const) {
          assert.equal(
            new Set(shapes.map((s) => s[key])).size,
            1,
            `every settings action shares one ${key}: ${JSON.stringify(shapes)}`,
          );
        }
        assert.ok(shapes[0]!.h >= 44, "and it is a finger's size");
        await sections.pick("share");
        await page
          .locator("#share .ui-setting-rows")
          .last()
          .screenshot({ path: path.join(out, `${width}-settings-sharing.png`) });
        await sections.pick("settings");
        await page
          .locator("#settings .ui-setting-rows")
          .first()
          .screenshot({ path: path.join(out, `${width}-settings-website.png`) });
      } else if (width === 1440) {
        await page.getByRole("tab", { name: "Sessions", exact: true }).click();
        await page.getByRole("tab", { name: "Sessions", exact: true }).press("End");
        assert.equal(
          await page
            .getByRole("tab", { name: "Settings", exact: true })
            .getAttribute("aria-selected"),
          "true",
        );
      }
      // Exercise stateful flows once at the narrowest width; every width still gets layout and theme checks.
      if (width === 320) {
        // The share link's button sits with what is public, on the Share tab.
        await sections.pick("share");
        await page.getByRole("button", { name: "Share", exact: true }).click();
        await page.getByRole("dialog", { name: "Share project" }).waitFor();
        assert.equal(
          await page.getByRole("dialog").evaluate((e) => e.contains(document.activeElement)),
          true,
          "the dialog takes the focus while remembering the opener",
        );
        assert.equal(
          await page.getByRole("dialog").evaluate((e) => e.contains(document.activeElement)),
          true,
        );
        await page.getByRole("button", { name: "Close", exact: true }).focus();
        await page.keyboard.press("Shift+Tab");
        assert.equal(
          await page
            .getByRole("button", { name: "Create link" })
            .evaluate((e) => e === document.activeElement),
          true,
          "Tab wraps inside the dialog",
        );

        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(
          await page
            .getByRole("button", { name: "Share", exact: true })
            .evaluate((e) => e === document.activeElement),
          true,
          "focus returns to the opener",
        );
        await mount("#feedback");
        await page.getByRole("tabpanel", { name: "Feedback" }).waitFor();
        await mount("?shared=1");
        assert.equal(await page.getByRole("link", { name: "Project settings" }).count(), 0);
        assert.equal(await page.getByRole("button", { name: "Make it happen" }).count(), 0);
        assert.equal(await page.getByText("Shared with you · Viewer").count(), 1, "names the role");
        assert.equal(await page.getByRole("link", { name: "Invite" }).count(), 0);
        assert.equal(
          await page.getByRole("link", { name: "Ask for a change" }).getAttribute("href"),
          "#ask",
          "a member asks on the page, not in a chat that runs in their own account",
        );
        await mount("?long=1");
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        await mount();
      }
      if (width <= 390) {
        // A Builder on someone else's project asks for a change right here:
        // it is built on the owner's builder, and the page says so and links
        // the build. The chat this used to open told Manu to install the
        // desktop app (walk as Manu, 2026-10-18).
        await mount("?shared=1&role=editor");
        assert.equal(await page.getByText("Shared with you · Builder").count(), 1);
        assert.equal(await page.getByRole("link", { name: "Ask Loki" }).count(), 0);
        await sections.pick("sessions");
        await page.getByRole("link", { name: "Ask for a change" }).click();
        const box = page.getByRole("textbox", { name: "Ask for a change to Loki" });
        await box.waitFor();
        await page.waitForFunction(() => {
          const r = document.getElementById("ask")?.getBoundingClientRect();
          return !!r && r.top >= 0 && r.top < innerHeight;
        });
        assert.match(
          await sections.current(),
          /^Overview/,
          "the box's section opens from any other",
        );
        await box.fill("Make the Log today link bigger");
        await page.keyboard.press("Enter");
        await page.getByText("Loki is building it now.", { exact: false }).waitFor();
        assert.deepEqual(asked, [{ text: "Make the Log today link bigger" }]);
        assert.equal(
          await page.getByRole("link", { name: "Follow it" }).getAttribute("href"),
          "/feedback/ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee/watch-fix",
        );
        assert.equal(await box.inputValue(), "", "a sent ask leaves the box empty");
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        await page.screenshot({ path: path.join(out, `${width}-builder-asked.png`) });
        await mount();
      }
      if (width === 1440) await page.getByRole("tab", { name: "Overview", exact: true }).click();
      await page.mouse.move(0, 0);
      for (const theme of ["light", "dark"]) {
        await page.evaluate(
          (theme) => document.documentElement.classList.toggle("dark", theme === "dark"),
          theme,
        );
        await page.waitForFunction(() => {
          const action = Array.from(document.querySelectorAll("a")).find(
            (el) => el.textContent?.trim() === "Open the site",
          );
          const title = document.querySelector("h1");
          return (
            action && title && getComputedStyle(action).color === getComputedStyle(title).color
          );
        });
        assert.equal(
          await page
            .getByRole("link", { name: "Open the site", exact: true })
            .evaluate((e) => getComputedStyle(e).color),
          await page.locator("h1").evaluate((e) => getComputedStyle(e).color),
          "secondary actions inherit the correct theme contrast",
        );
        await page
          .locator(".ui-project-workspace")
          .screenshot({ path: path.join(out, `${width}-${theme}-workspace.png`) });
        await page.screenshot({ path: path.join(out, `${width}-${theme}.png`), fullPage: true });
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        `✓ ${width}px: hierarchy, section navigation, retained edits, sharing, deep links, and shared access`,
      );
    }
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
