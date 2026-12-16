/**
 * The heap warn line (hotfix, 13-15 Dec 2026): silent below 75% of the heap
 * limit, one line with used / limit / percent / rss above it, started once.
 *
 * Run: npx tsx scripts/test/heap-watch.ts
 */
import assert from "node:assert/strict";
import { heapWarning, startHeapWatch } from "../../src/lib/heap-watch";

const MB = 1024 * 1024;

async function main() {
  assert.equal(heapWarning({ used_heap_size: 200 * MB, heap_size_limit: 400 * MB }), null);
  assert.equal(heapWarning({ used_heap_size: 300 * MB, heap_size_limit: 400 * MB }), null);
  assert.equal(
    heapWarning({ used_heap_size: 340 * MB, heap_size_limit: 400 * MB }, 700 * MB),
    "[heap] used 340 MB of 400 MB limit (85%), rss 700 MB",
  );
  assert.equal(heapWarning({ used_heap_size: 1, heap_size_limit: 0 }), null);
  console.log("  ✓ silent at or below 75%, one line above it");

  const lines: string[] = [];
  let used = 100 * MB;
  const stop = startHeapWatch({
    read: () => ({ used_heap_size: used, heap_size_limit: 400 * MB }),
    rss: () => 500 * MB,
    warn: (l) => lines.push(l),
    everyMs: 5,
  });
  assert.equal(startHeapWatch(), stop, "a second start returns the running watch");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(lines.length, 0);
  used = 380 * MB;
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(lines.length >= 1 && lines[0].startsWith("[heap] used 380 MB of 400 MB limit (95%)"));
  stop();
  const count = lines.length;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(lines.length, count, "stopped watch says nothing more");
  console.log("  ✓ watch warns on the interval, starts once, stops");
  console.log("heap-watch: all passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
