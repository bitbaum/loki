import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { expect, it } from "vitest";

/**
 * A component nobody shows is a feature nobody has. The chat sat in this
 * repository for weeks, installed, typed and listed in package-plan.json, and
 * was on no page. So: start at the pages and routes, follow the imports, and
 * whatever under components/ is never reached fails here.
 */
const ROOT = process.cwd();
const files = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .map((name) => join(ROOT, dir, name))
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));

function resolved(from: string, name: string): string | null {
  const base = name.startsWith("@/")
    ? join(ROOT, name.slice(2))
    : name.startsWith(".")
      ? join(dirname(from), name)
      : null;
  if (!base) return null;
  const found = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ];
  return found.find((path) => existsSync(path) && statSync(path).isFile()) ?? null;
}

function reached(from: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...from];
  for (let path = queue.pop(); path; path = queue.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    for (const [, name] of readFileSync(path, "utf8").matchAll(
      /(?:from|import)\s*\(?\s*["']([^"']+)["']/g,
    )) {
      const next = resolved(path, name!);
      if (next) queue.push(next);
    }
  }
  return seen;
}

it("every component is on a page", () => {
  const shown = reached(files("app"));
  const unused = files("components")
    .filter((path) => !shown.has(path))
    .map((path) => relative(ROOT, path));
  expect(unused).toEqual([]);
});
