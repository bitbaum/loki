/**
 * How much JavaScript each page of the built app sends (redesign PRD, R22: "the
 * proposed 200 kB a page is already missed by every public page; a page growing
 * past its measured size fails a check", decided 14 Dec).
 *
 * Read from the build output, so it runs in CI on every build with no browser:
 * each page has a client-reference manifest that lists the exact files it
 * loads (its own and its layouts'), and the app shell adds the root files. The
 * size of a route is the gzipped size of that union of files, in kB. That is a
 * proxy for "JavaScript sent", not the number a browser reports; what matters
 * is that it is measured the same way every time, so a rise is real.
 *
 * Pure functions here; the command is check-js-budget.ts.
 */
import { gzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";

/** A page's modules are "[project]/src/app/(app)/inbox/page"; its layouts are the "layout" modules above it. */
function moduleDir(key: string): string | null {
  const m = key.match(/^\[project\]\/(src\/app(?:\/.*)?)\/(page|layout)$/);
  return m ? m[1]! : null;
}

/** Pure: the files one route loads, from its manifest's entryJSFiles. */
export function routeFiles(
  pageKey: string,
  entryJSFiles: Record<string, readonly string[]>,
  rootFiles: readonly string[],
): string[] {
  const pageDir = moduleDir(pageKey);
  const files = new Set<string>(rootFiles);
  if (pageDir === null) return [...files];
  for (const [key, list] of Object.entries(entryJSFiles)) {
    const dir = moduleDir(key);
    if (dir === null) continue;
    const isPage = key === pageKey;
    // A layout counts only when it sits above (or at) the page's folder.
    const isParentLayout =
      key.endsWith("/layout") && (pageDir === dir || pageDir.startsWith(`${dir}/`));
    if (isPage || isParentLayout) for (const f of list) files.add(f);
  }
  return [...files].filter((f) => f.endsWith(".js")).sort();
}

/** Parse a `page_client-reference-manifest.js` into [route, entryJSFiles]. */
export function parseClientManifest(source: string): {
  route: string;
  entryJSFiles: Record<string, string[]>;
} {
  const head = source.match(/__RSC_MANIFEST\["([^"]+)"\]\s*=\s*/);
  if (!head) throw new Error("not a client-reference manifest");
  const start = source.indexOf("{", head.index! + head[0].length - 1);
  const end = source.lastIndexOf("}");
  const parsed = JSON.parse(source.slice(start, end + 1)) as {
    entryJSFiles?: Record<string, string[]>;
  };
  return { route: head[1]!, entryJSFiles: parsed.entryJSFiles ?? {} };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** kB, one decimal, rounded up so a rise is never hidden by rounding down. */
const kb = (bytes: number) => Math.ceil((bytes / 1024) * 10) / 10;

/**
 * Measure every page of a build. `nextDir` is the `.next` folder (it needs
 * `static/`, `build-manifest.json` and `server/app/**` manifests).
 * Returns route → gzipped kB.
 */
export function measureBuild(nextDir: string): Record<string, number> {
  const buildManifest = JSON.parse(
    fs.readFileSync(path.join(nextDir, "build-manifest.json"), "utf8"),
  ) as { rootMainFiles?: string[]; polyfillFiles?: string[] };
  const rootFiles = [
    ...(buildManifest.rootMainFiles ?? []),
    ...(buildManifest.polyfillFiles ?? []),
  ];

  const sizeCache = new Map<string, number>();
  const sizeOf = (file: string) => {
    let n = sizeCache.get(file);
    if (n === undefined) {
      const p = path.join(nextDir, file);
      n = fs.existsSync(p) ? gzipSync(fs.readFileSync(p), { level: 6 }).length : 0;
      sizeCache.set(file, n);
    }
    return n;
  };

  const result: Record<string, number> = {};
  const appDir = path.join(nextDir, "server", "app");
  for (const file of walk(appDir)) {
    if (!file.endsWith("page_client-reference-manifest.js")) continue;
    const { route, entryJSFiles } = parseClientManifest(fs.readFileSync(file, "utf8"));
    const pageKey = `[project]/src/app${route.replace(/\/page$/, "")}/page`;
    const files = routeFiles(pageKey, entryJSFiles, rootFiles);
    result[route.replace(/\/page$/, "") || "/"] = kb(files.reduce((sum, f) => sum + sizeOf(f), 0));
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

export type BudgetVerdict = {
  /** Routes that grew past their baseline (and the tolerance). */
  grew: Array<{ route: string; was: number; now: number }>;
  /** Routes in the baseline that this build no longer has. */
  gone: string[];
  /** Routes with no baseline yet: listed, never a failure. */
  added: string[];
  /** Routes that got smaller: the baseline may be lowered. */
  shrank: Array<{ route: string; was: number; now: number }>;
};

/** The room a route has above its baseline before it counts as growth: gzip and chunk splits move a little. */
export function toleranceKb(was: number): number {
  return Math.max(2, was * 0.01);
}

/** Pure: compare a build with the baseline. A route may fall or hold; it may not grow. */
export function compareToBaseline(
  baseline: Record<string, number>,
  now: Record<string, number>,
): BudgetVerdict {
  const verdict: BudgetVerdict = { grew: [], gone: [], added: [], shrank: [] };
  for (const [route, was] of Object.entries(baseline)) {
    const n = now[route];
    if (n === undefined) verdict.gone.push(route);
    else if (n > was + toleranceKb(was)) verdict.grew.push({ route, was, now: n });
    else if (n < was - toleranceKb(was)) verdict.shrank.push({ route, was, now: n });
  }
  for (const route of Object.keys(now))
    if (baseline[route] === undefined) verdict.added.push(route);
  return verdict;
}
