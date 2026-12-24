import assert from "node:assert/strict";
import {
  runnerTransport,
  workspaceTransport,
} from "../../src/components/terminal/terminal-transport";
import { createWriteOnce } from "../../src/lib/write-once";
import { terminalInputChunks } from "../../src/lib/terminal-input";
async function main() {
  const unicode = "a🍊漢字".repeat(2000);
  const chunks = [...terminalInputChunks(unicode)];
  assert.equal(Buffer.concat(chunks.map((c) => Buffer.from(c))).toString(), unicode);
  assert(chunks.every((c) => c.length <= 1500));
  const original = globalThis.fetch;
  const calls: { url: string; body: unknown }[] = [];
  try {
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response("offline", { status: 503 });
    };
    await assert.rejects(runnerTransport("petvity", "cloud").sendKey("hello"), /503/);
    const { id, ...first } = calls[0].body as Record<string, unknown>;
    assert.ok(typeof id === "string" && id.length > 0, "a write has its own id");
    assert.deepEqual(first, {
      kind: "key",
      tab: "petvity",
      data: "hello",
      channel: "cloud",
    });
    await assert.rejects(workspaceTransport("workspace").sendKey("hello"), /503/);
    // No response at all: tried once more on a fresh connection, then said
    // in words (not the browser's "Failed to fetch").
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts++;
      throw new Error("network down");
    };
    await assert.rejects(runnerTransport("petvity").sendKey("hello"), /Could not reach Loki/);
    assert.equal(attempts, 2, "a dropped send is retried once, not more");
    // A send that only the first try dropped arrives, and nobody is told.
    attempts = 0;
    const ids: unknown[] = [];
    globalThis.fetch = async (_url, init) => {
      ids.push((JSON.parse(String(init?.body)) as { id?: unknown }).id);
      if (++attempts === 1) throw new Error("connection reset");
      return new Response("{}", { status: 200 });
    };
    await runnerTransport("petvity").sendKey("hello");
    assert.equal(attempts, 2);
    assert.equal(ids[0], ids[1], "sent again under the same id");
    await runnerTransport("petvity").sendKey("hello");
    assert.notEqual(ids[2], ids[0], "typing the same words again is another write");
    globalThis.fetch = async () => {
      throw new Error("network down");
    };
    runnerTransport("petvity").sendResize(80, 24);
    await new Promise((r) => setTimeout(r, 0));
    globalThis.fetch = async () => new Response("{}", { status: 200 });
    await runnerTransport("petvity", "cloud").sendKey("\r");
  } finally {
    globalThis.fetch = original;
  }
  const once = createWriteOnce(1000, 3);
  assert.equal(once.take("a", 0), true);
  assert.equal(once.take("a", 500), false, "the second try is not typed");
  once.release("a");
  assert.equal(once.take("a", 600), true, "a failed write may be sent again");
  assert.equal(once.take("a", 1700), true, "and it is forgotten after a while");
  console.log("✓ terminal input exposes network/HTTP failure while resize stays best-effort");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
