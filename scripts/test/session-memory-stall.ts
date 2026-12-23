/**
 * A session near its memory limit shows it and is asked to save first; one
 * that went quiet can be nudged from the alert itself (R39). The notification
 * runs through the real public/sw.js.
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { sanitizePaneSessionFacts } from "@/db/schema/runtime-snapshots";
import { nearCapPrompt } from "@/lib/agent-execution/box-watch";
import { memoryGauge, sessionMemoryOf } from "@/lib/session-memory";
import { stallNotice } from "@/lib/session-notices";
import { CANCEL_KEY, STALL_ACTS, STALL_LABEL, stalledSessionOf } from "@/lib/session-stall";
import { boxMemory, noteBoxMemory } from "../../desktop/src/main/session-ends";

const GB = 1024 ** 3;
const held = (gb: number) => ({ heldBytes: gb * GB, capBytes: 5 * GB });

// The gauge.
assert.deepEqual(memoryGauge(held(2.5)), {
  share: 0.5,
  tone: "ok",
  words: "2.5 of 5.0 GB",
  note: null,
});
assert.equal(memoryGauge(held(4))!.tone, "warn", "from 80% on");
assert.match(memoryGauge(held(4))!.note!, /^Near its limit/);
assert.equal(memoryGauge(held(7))!.tone, "over");
assert.equal(memoryGauge(held(7))!.share, 1);
assert.equal(memoryGauge(null), null, "not measured is not zero");
assert.equal(sessionMemoryOf({ heldBytes: 0, capBytes: 5 }), null);
assert.deepEqual(sanitizePaneSessionFacts({ memory: { heldBytes: 9.4, capBytes: 20 } }), {
  memory: { heldBytes: 9, capBytes: 20 },
});

// The runner's reading, and an old one says nothing.
noteBoxMemory("loki~4a6dbded", 2 * GB, 5 * GB, 1_000_000);
assert.deepEqual(boxMemory("Loki~4a6dbded", 1_010_000), held(2));
assert.equal(boxMemory("loki~4a6dbded", 1_000_000 + 10 * 60_000), null);

const ask = nearCapPrompt({ why: "near-cap", ...held(4.1) });
assert.match(
  ask,
  /^Message from Loki, not from the person: This session holds 4\.1 GB of the 5\.0 GB/,
);
assert.match(ask, /Commit what you have now/);

// The alert knows which session it is about.
const now = Date.parse("2026-12-23T03:00:00Z");
const quiet = {
  tab: "loki~4a6dbded",
  projectKey: "loki",
  machine: "cloud",
  title: null,
  activity: { stalled: true, lastActivityAt: now - 6 * 60_000 },
};
const notice = stallNotice(quiet, now)!;
assert.deepEqual(stalledSessionOf({ stall: notice.stall }), {
  tab: "loki~4a6dbded",
  channel: "cloud",
});
assert.equal(stallNotice({ ...quiet, machine: "other" }, now)!.stall, undefined);
assert.equal(stalledSessionOf({ stall: { tab: 3, channel: "cloud" } }), null);
assert.equal(CANCEL_KEY, String.fromCharCode(3), "Ctrl+C");

// The notification: its buttons, what a tap sends, and what is said after.
type Shown = { title: string; options: { body: string; actions?: unknown[]; data?: unknown } };
const shown: Shown[] = [];
const sent: { url: string; body: unknown }[] = [];
const opened: string[] = [];
const on: Record<string, (e: unknown) => void> = {};
let reply: () => Promise<{ json: () => Promise<unknown> }> = async () => ({
  json: async () => ({
    ok: true,
    sent: false,
    message: "It is working again, so nothing was sent.",
  }),
});
const self = {
  addEventListener: (name: string, fn: (e: unknown) => void) => (on[name] = fn),
  location: { origin: "https://loki.test" },
  registration: {
    showNotification: async (title: string, options: Shown["options"]) =>
      void shown.push({ title, options }),
  },
  clients: { matchAll: async () => [], openWindow: async (u: string) => void opened.push(u) },
};
vm.runInNewContext(readFileSync("public/sw.js", "utf8"), {
  self,
  URL,
  console,
  caches: {},
  fetch: async (url: string, init: { body: string }) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return reply();
  },
});
async function fire(name: string, event: Record<string, unknown>) {
  const waits: Promise<unknown>[] = [];
  on[name]!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
  await Promise.all(waits);
}

void (async () => {
  const payload = {
    title: notice.title,
    body: notice.line,
    url: "/terminal?tab=loki~4a6dbded",
    tag: "session-look:loki~4a6dbded",
    stall: notice.stall,
    actions: STALL_ACTS.map((act) => ({ action: act, title: STALL_LABEL[act] })),
  };
  await fire("push", { data: { json: () => payload } });
  assert.equal(shown[0]!.options.actions!.length, 2);
  const notification = {
    title: shown[0]!.title,
    tag: payload.tag,
    data: shown[0]!.options.data,
    close: () => {},
  };
  await fire("notificationclick", { action: "nudge", notification });
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
    {
      url: "/api/control/session-stall",
      body: { tab: "loki~4a6dbded", channel: "cloud", act: "nudge" },
    },
  ]);
  assert.equal(shown[1]!.options.body, "It is working again, so nothing was sent.");
  assert.deepEqual(opened, [], "a button does not open Loki");

  reply = async () => {
    throw new Error("offline");
  };
  await fire("notificationclick", { action: "cancel", notification });
  assert.match(shown[2]!.options.body, /^It was not sent/);

  // A tap on the notification itself opens the session, as before.
  await fire("notificationclick", { action: "", notification });
  assert.deepEqual(opened, ["/terminal?tab=loki~4a6dbded"]);
  console.log("session-memory-stall: ok");
  process.exit(0);
})();
