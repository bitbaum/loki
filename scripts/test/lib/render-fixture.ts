/**
 * Renders app components in a real browser with the app's real stylesheet,
 * without a server or a database: the page is a bundle of the components
 * named by the caller, fed fixture data. Browser tests and walk screenshots
 * share it, so a picture in a walk folder shows exactly what a test checked.
 *
 *   const stage = await openStage({ entry: `import {X} from './src/…'; …` });
 *   if (!stage) return;                       // no Chromium here; CI runs it
 *   const page = await stage.page({ width: 390, height: 844, theme: "dark" });
 *   await stage.mount(page, "name", props);
 *   await stage.close();
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import tailwind from "@tailwindcss/postcss";

export type StageView = {
  width: number;
  height: number;
  theme: "dark" | "light";
  /** Text direction of the page; `rtl` checks the mirrored layout. */
  dir?: "ltr" | "rtl";
  /** The reader's time zone; the machine's own when absent. */
  timeZone?: string;
};

export type Stage = {
  page: (view: StageView) => Promise<Page>;
  mount: (page: Page, name: string, props?: unknown) => Promise<void>;
  close: () => Promise<void>;
};

let cssCache: string | null = null;
async function appCss(): Promise<string> {
  if (cssCache) return cssCache;
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
  const from = path.resolve("src/app/globals.css");
  const out = await postcss([tailwind()]).process(fs.readFileSync(from, "utf8"), { from });
  cssCache = out.css as string;
  return cssCache;
}

/**
 * The app's own typeface, inlined. A lane's sandbox has no system fonts at
 * all, and a browser with no font draws no text: every picture would be
 * boxes and rings. The app ships Geist (the `geist` package), so the stage
 * uses the same files and a page looks the same here, on a laptop and in CI.
 */
const STAGE_FONTS: Record<string, string> = {
  "/stage-font/sans.ttf": "geist-sans/Geist-Variable.ttf",
  "/stage-font/mono.ttf": "geist-mono/GeistMono-Variable.ttf",
};
const FONT_CSS =
  `@font-face{font-family:"Geist Stage";src:url(/stage-font/sans.ttf) format("truetype");font-weight:100 900;font-display:block}` +
  `@font-face{font-family:"Geist Mono Stage";src:url(/stage-font/mono.ttf) format("truetype");font-weight:100 900;font-display:block}` +
  `:root{--font-geist-sans:"Geist Stage",system-ui,sans-serif;--font-geist-mono:"Geist Mono Stage",ui-monospace,monospace}`;

function stageFont(url: string): Buffer | null {
  const file = STAGE_FONTS[new URL(url).pathname];
  if (!file) return null;
  const full = path.resolve("node_modules/geist/dist/fonts", file);
  return fs.existsSync(full) ? fs.readFileSync(full) : null;
}

/**
 * `entry` is module source that ends by assigning `window.stage`, an object of
 * named render functions: `window.stage = { prd: (props) => <PrdView {...props}/> }`.
 */
export async function openStage(input: {
  /** The test is about motion itself, so the page may animate. */
  moves?: boolean;
  entry: string;
  /** Answers for `fetch` calls the components make, by URL suffix. */
  routes?: Record<string, unknown>;
  /**
   * Modules replaced for the stage, by name: the source to use instead. For a
   * module that needs the running app (a session, a provider), so a screen
   * that reads one can still be drawn with fixture data.
   */
  modules?: Record<string, string>;
  label: string;
}): Promise<Stage | null> {
  const css = await appCss();
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `import React from 'react';import{createRoot}from'react-dom/client';
        ${input.entry}
        const root=createRoot(document.getElementById('app'));
        window.mount=(name,props)=>root.render(window.stage[name](props));`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    tsconfig: "tsconfig.json",
    // The page has the app's stylesheet; one a component imports is not a module.
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "next-fixtures",
        setup(b) {
          b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({
            path: a.path,
            namespace: "fixture",
          }));
          // A test puts the address's query in window.stageQuery.
          b.onLoad({ filter: /navigation$/, namespace: "fixture" }, () => ({
            loader: "js",
            contents:
              "export const usePathname=()=>'/';export const useRouter=()=>({push(){},replace(){},refresh(){},back(){}});export const useSearchParams=()=>new URLSearchParams(window.stageQuery);",
          }));
          for (const [name, contents] of Object.entries(input.modules ?? {})) {
            const exact = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`);
            b.onResolve({ filter: exact }, () => ({ path: name, namespace: "stage-module" }));
            b.onLoad({ filter: exact, namespace: "stage-module" }, () => ({
              loader: "tsx",
              resolveDir: process.cwd(),
              contents,
            }));
          }
          b.onLoad({ filter: /link$/, namespace: "fixture" }, () => ({
            loader: "jsx",
            resolveDir: process.cwd(),
            contents:
              "import React from 'react';export default function Link({href,children,prefetch,...rest}){return <a href={typeof href==='string'?href:'#'} {...rest}>{children}</a>}",
          }));
        },
      },
    ],
  });

  let browser: Browser;
  try {
    // STAGE_CHROME: an installed Chrome, where Playwright's own download is
    // not there (a laptop short of disk).
    browser = await chromium.launch({
      args: ["--no-sandbox"],
      ...(process.env.STAGE_CHROME ? { executablePath: process.env.STAGE_CHROME } : {}),
    });
  } catch (error) {
    if (process.env.CI) throw error;
    console.log(`↷ ${input.label} skipped: Chromium unavailable; CI runs it`);
    return null;
  }

  return {
    async page(view) {
      const page = await browser.newPage({
        viewport: { width: view.width, height: view.height },
        isMobile: view.width < 768,
        hasTouch: view.width < 1024,
        colorScheme: view.theme,
        // Nothing moves while it is measured: a 44 px button inside a sheet
        // that is still sliding in reads as 43.99997 (two false alarms, 24 Dec).
        reducedMotion: input.moves ? "no-preference" : "reduce",
        ...(view.timeZone ? { timezoneId: view.timeZone } : {}),
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      (page as Page & { stageErrors?: string[] }).stageErrors = errors;
      await page.route("**/*", (r) => {
        const url = r.request().url();
        const font = stageFont(url);
        if (font) return r.fulfill({ contentType: "font/ttf", body: font });
        const hit = Object.keys(input.routes ?? {}).find((suffix) => url.endsWith(suffix));
        if (hit) {
          // `{ status: 500, body }` stages a route that fails.
          const staged = input.routes?.[hit] as { status?: unknown; body?: unknown } | undefined;
          const fails = typeof staged?.status === "number" && "body" in (staged ?? {});
          return r.fulfill({
            status: fails ? (staged!.status as number) : 200,
            contentType: "application/json",
            body: JSON.stringify(fails ? staged!.body : input.routes?.[hit]),
          });
        }
        return r.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="en" dir="${view.dir ?? "ltr"}" class="${view.theme === "dark" ? "dark" : ""}" data-theme="${view.theme}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}${FONT_CSS}html,body{font-family:var(--font-geist-sans)!important}</style><body class="bg-surface-page text-text-primary"><main id="content" class="app-main"><div id="app" class="app-page"></div></main></body></html>`,
        });
      });
      await page.goto("http://stage.fixture/");
      await page.evaluate(() =>
        Object.assign(window, { process: { env: { NODE_ENV: "production" } } }),
      );
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      // Text must not be measured or photographed before its font is in.
      await page.evaluate(async () => {
        await Promise.all([
          document.fonts.load('16px "Geist Stage"'),
          document.fonts.load('16px "Geist Mono Stage"'),
        ]);
        await document.fonts.ready;
      });
      return page;
    },
    async mount(page, name, props) {
      await page.evaluate(
        ([n, p]) =>
          (window as unknown as { mount: (n: string, p: unknown) => void }).mount(n as string, p),
        [name, props ?? {}] as const,
      );
    },
    close: () => browser.close(),
  };
}

/** Page errors collected since the page opened. */
export function stageErrors(page: Page): string[] {
  return (page as Page & { stageErrors?: string[] }).stageErrors ?? [];
}

/** Elements a person taps that are smaller than 44 px in either direction. */
export function smallTapTargets(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((els) =>
    els
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.height < 43.5 || box.width < 43.5))
      .map(
        ({ el, box }) =>
          `${(el.textContent ?? "").trim().slice(0, 40)} (${Math.round(box.width)}×${Math.round(box.height)})`,
      ),
  );
}
