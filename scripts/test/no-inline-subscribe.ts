// No hook hands React a subscribe function written inline.
//
// `useSyncExternalStore((listener) => store.subscribe(listener), …)` gives
// React a new function on every render, so it unsubscribes and subscribes
// again after each one. With a store that fetches when its first reader
// arrives, a page with one reader then asks again after every answer: on
// 13 Dec 2026 the status hook made 8,267 requests in a few minutes that way,
// and no unit test or staged picture showed it. The functions belong at the
// top of the file (or in a ref or useCallback with stable inputs).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const walk = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );

const inline = (source: string): string[] =>
  [...source.matchAll(/useSyncExternalStore\(\s*([^,]{1,200}),/g)]
    .map((m) => m[1]!.trim().replace(/\s+/g, " "))
    .filter(
      (first) => first.startsWith("(") || first.includes("=>") || first.startsWith("function"),
    );

let calls = 0;
const found: string[] = [];
for (const file of [...walk("src"), ...walk("desktop/src")]) {
  const source = fs.readFileSync(file, "utf8");
  calls += (source.match(/useSyncExternalStore\(/g) ?? []).length;
  for (const first of inline(source)) found.push(`${file}: ${first.slice(0, 80)}`);
}
assert.ok(calls > 20, "the scan sees the hooks");
assert.deepEqual(
  found,
  [],
  "a subscribe function written inline re-subscribes on every render: move it to the top of the file",
);

// The scan does catch the form that caused the storm, and leaves the fixed form alone.
assert.equal(
  inline("useSyncExternalStore(\n  (listener) => statusStore().subscribe(listener),\n  get,\n)")
    .length,
  1,
);
assert.equal(inline("useSyncExternalStore(subscribe, getView, getServerView)").length, 0);
console.log(`no-inline-subscribe: ok (${calls} calls)`);
