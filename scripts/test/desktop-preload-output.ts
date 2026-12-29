/**
 * The desktop preload a sandboxed window loads. Each entry is one CommonJS
 * file that requires only electron. A shared chunk or an import leaves
 * window.lokiDesktop undefined, and the banner cannot show.
 *
 * Run after `pnpm run check:desktop`: npx tsx scripts/test/desktop-preload-output.ts
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "desktop", "out", "preload");
if (!existsSync(dir)) {
  console.log("desktop-preload-output: SKIP (no desktop build)");
  process.exit(0);
}

const names = ["index", "remote", "remote-banner"];
const entries = readdirSync(dir);
assert.equal(
  entries.some((name) => name.endsWith(".mjs")),
  false,
  `preload output is ESM: ${entries.join(", ")}`,
);
assert.equal(existsSync(join(dir, "chunks")), false, "preload output has a chunks directory");

for (const name of names) {
  const file = join(dir, `${name}.js`);
  assert.equal(existsSync(file), true, `${name}.js is missing`);
  const source = readFileSync(file, "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m, `${name}.js has an import statement`);
  assert.doesNotMatch(source, /^\s*export\s/m, `${name}.js has an export statement`);
  const required = [...source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    required,
    ["electron"],
    `${name}.js requires ${required.join(", ") || "nothing"}`,
  );
}

const main = readFileSync(join(process.cwd(), "desktop", "src", "main", "index.ts"), "utf8");
const workbench = readFileSync(
  join(process.cwd(), "desktop", "src", "main", "workbench-windows.ts"),
  "utf8",
);
const host = readFileSync(join(process.cwd(), "desktop", "src", "main", "remote-host.ts"), "utf8");
assert.match(main, /preload\/index\.js/);
assert.match(workbench, /preload\/index\.js/);
assert.match(host, /preload\/\$\{name\}\.js/);
assert.doesNotMatch(host, /\.mjs/);

console.log("desktop-preload-output: ok");
