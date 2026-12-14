// The page-size ratchet (scripts/ci/js-budget.ts, check-js-budget.ts): what a
// page loads, how it is measured, and when a page "grew". A tiny fake build.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  compareToBaseline,
  measureBuild,
  parseClientManifest,
  routeFiles,
  toleranceKb,
} from "../ci/js-budget";

// Which files a route loads: its page, the layouts ABOVE it, and the shell.
const entry = {
  "[project]/src/app/layout": ["static/chunks/root.js"],
  "[project]/src/app/(app)/layout": ["static/chunks/app.js"],
  "[project]/src/app/(app)/inbox/page": ["static/chunks/inbox.js"],
  "[project]/src/app/(app)/projects/page": ["static/chunks/projects.js"],
  "[project]/src/app/(app)/projects/layout": ["static/chunks/projects-layout.js"],
  "[project]/src/app/error": ["static/chunks/error.js"],
};
assert.deepEqual(
  routeFiles("[project]/src/app/(app)/inbox/page", entry, ["static/chunks/shell.js"]),
  [
    "static/chunks/app.js",
    "static/chunks/inbox.js",
    "static/chunks/root.js",
    "static/chunks/shell.js",
  ],
  "page + the layouts above it + the shell; not a sibling's page or layout, not error",
);
assert.ok(
  routeFiles("[project]/src/app/(app)/projects/page", entry, []).includes(
    "static/chunks/projects-layout.js",
  ),
  "a layout in the page's own folder counts",
);
assert.deepEqual(
  routeFiles("[project]/src/app/page", entry, []),
  ["static/chunks/root.js"],
  "the root page loads only the root layout",
);

// Manifest parsing.
const manifestSource = (route: string) =>
  `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST["${route}"] = ${JSON.stringify({ moduleLoading: { prefix: "" }, entryJSFiles: entry })};\n`;
assert.equal(parseClientManifest(manifestSource("/(app)/inbox/page")).route, "/(app)/inbox/page");
assert.throws(() => parseClientManifest("nothing here"));

// Measuring a whole fake build.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "js-budget-"));
try {
  const next = path.join(root, ".next");
  const chunks = path.join(next, "static", "chunks");
  fs.mkdirSync(chunks, { recursive: true });
  // Incompressible-ish content so gzip sizes are stable and distinct.
  const blob = (bytes: number, seed: number) => {
    // A hash chain: deterministic and incompressible, so gzip size ~ raw size.
    const parts: Buffer[] = [];
    let h = createHash("sha256").update(String(seed)).digest();
    for (let n = 0; n < bytes; n += h.length) {
      parts.push(h);
      h = createHash("sha256").update(h).digest();
    }
    return Buffer.concat(parts).subarray(0, bytes);
  };
  for (const [name, bytes] of [
    ["shell.js", 20_000],
    ["root.js", 10_000],
    ["app.js", 10_000],
    ["inbox.js", 40_000],
    ["projects.js", 5_000],
    ["projects-layout.js", 1_000],
    ["error.js", 90_000],
  ] as const) {
    fs.writeFileSync(path.join(chunks, name), blob(bytes, bytes));
  }
  fs.writeFileSync(
    path.join(next, "build-manifest.json"),
    JSON.stringify({ rootMainFiles: ["static/chunks/shell.js"], polyfillFiles: [] }),
  );
  for (const route of ["/(app)/inbox/page", "/(app)/projects/page"]) {
    const dir = path.join(next, "server", "app", route.replace(/\/page$/, ""));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "page_client-reference-manifest.js"), manifestSource(route));
  }
  const measured = measureBuild(next);
  assert.deepEqual(Object.keys(measured), ["/(app)/inbox", "/(app)/projects"]);
  // Random bytes do not compress: gzip size ~ the raw size (+ a few bytes).
  assert.ok(
    Math.abs(measured["/(app)/inbox"]! - 80_000 / 1024) < 1,
    `inbox ${measured["/(app)/inbox"]}`,
  );
  assert.ok(
    measured["/(app)/projects"]! < measured["/(app)/inbox"]!,
    "a page with less to load measures smaller",
  );
  assert.ok(
    measured["/(app)/inbox"]! < (80_000 + 90_000) / 1024,
    "the error page's files are not counted in the inbox",
  );

  // The command: no baseline is an error; --update writes one; then it passes.
  const run = (...args: string[]) =>
    spawnSync("npx", ["tsx", path.resolve("scripts/ci/check-js-budget.ts"), next, ...args], {
      cwd: root,
      encoding: "utf8",
    });
  assert.equal(run().status, 2, "no baseline: told to create one, not silently green");
  assert.equal(run("--update").status, 0);
  assert.equal(run().status, 0, "the same build passes its own baseline");
  // Grow a page past the tolerance: the check must fail.
  const baselineFile = path.join(root, "docs", "budgets", "js-per-route.json");
  const written = JSON.parse(fs.readFileSync(baselineFile, "utf8"));
  written.routes["/(app)/inbox"] = measured["/(app)/inbox"]! - 20;
  fs.writeFileSync(baselineFile, JSON.stringify(written));
  const grown = run();
  assert.equal(grown.status, 1, "a page 20 kB over its baseline fails");
  assert.match(grown.stderr, /\/\(app\)\/inbox/);
  // An empty build measures nothing and says so.
  const empty = spawnSync(
    "npx",
    ["tsx", path.resolve("scripts/ci/check-js-budget.ts"), path.join(root, "nope")],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  assert.equal(empty.status, 2);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

// The comparison rules, without a build.
const base = { "/a": 100, "/b": 100, "/c": 100, "/gone": 50 };
const v = compareToBaseline(base, {
  "/a": 100 + toleranceKb(100) - 0.1,
  "/b": 120,
  "/c": 80,
  "/new": 10,
});
assert.deepEqual(
  v.grew.map((g) => g.route),
  ["/b"],
  "only the page past its tolerance grew",
);
assert.deepEqual(
  v.shrank.map((g) => g.route),
  ["/c"],
);
assert.deepEqual(v.added, ["/new"]);
assert.deepEqual(v.gone, ["/gone"]);
assert.equal(toleranceKb(100), 2, "at least 2 kB of room");
assert.equal(toleranceKb(400), 4, "1% of a big page");

console.log("js-budget: ok");
