/**
 * Looking at a terminal never writes to it, and a session someone started is
 * never answered with the home terminal (23 Dec 2026: "New session" with
 * Codex showed Claude Home). Also: a message that is too long says so.
 */
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { runnerTransport } from "../../src/components/terminal/terminal-transport";
import { tabsWithoutHomeStandIn } from "../../src/components/terminal/started-session";
import { HOME_TAB } from "../../src/lib/home-terminal";
import { MESSAGE_MAX_CHARS, tooLongMessage } from "../../src/lib/message-length";
import { readJsonBody, z } from "../../src/lib/api/route-helpers";

const RAW = "/api/control/tab-inject-raw";
const sent: { url: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
  return new Response("{}", { status: 200 });
}) as typeof fetch;

async function main() {
  const view = runnerTransport("shop~f9ec2ec9", "cloud");

  // What the view and xterm do by themselves.
  view.sendResize(120, 40);
  for (const report of ["\x1b[?1;2c", "\x1b[12;40R", "\x1b[I", "\x1b[O", "\x1b[?62;22c\x1b[I"]) {
    await view.sendKey(report);
  }
  const byItself = sent.splice(0);
  assert.ok(!byItself.some((s) => s.url === RAW), "nothing went to the session's input");
  assert.deepEqual(byItself, [
    {
      url: "/api/control/peek-stream",
      body: { tab: "shop~f9ec2ec9", cols: 120, rows: 40, channel: "cloud" },
    },
  ]);

  // What a person types still arrives, byte for byte.
  for (const key of ["a", "\r", "\x1b", "\x1b[A", "\x1bOA", "\x1b[200~hi\x1b[201~"]) {
    await view.sendKey(key);
  }
  assert.deepEqual(
    sent.map((s) => [s.url, s.body.data]),
    ["a", "\r", "\x1b", "\x1b[A", "\x1bOA", "\x1b[200~hi\x1b[201~"].map((key) => [RAW, key]),
  );

  // Home does not stand in for a session that is not listed (yet, or any more).
  const codex = "shop~2e49dc3b";
  assert.deepEqual(tabsWithoutHomeStandIn([HOME_TAB, "loki"], codex), ["loki"]);
  assert.deepEqual(tabsWithoutHomeStandIn([HOME_TAB], codex), []);
  assert.deepEqual(tabsWithoutHomeStandIn([HOME_TAB, codex.toUpperCase()], codex), [
    HOME_TAB,
    codex.toUpperCase(),
  ]);
  assert.deepEqual(tabsWithoutHomeStandIn([HOME_TAB, "loki"], null), [HOME_TAB, "loki"]);

  // Over the limit: how long it is, the limit, and that nothing was sent.
  const post = (text: string) =>
    readJsonBody(
      new NextRequest("http://loki.test/", { method: "POST", body: JSON.stringify({ text }) }),
      z.object({ text: z.string().max(MESSAGE_MAX_CHARS) }),
    );
  const refused = await post("x".repeat(5214));
  assert.ok(refused instanceof Response);
  assert.equal(refused.status, 400);
  assert.equal(((await refused.json()) as { error: string }).error, tooLongMessage(5214));
  assert.match(tooLongMessage(5214), /5,214 characters and the limit is 4,000\. Nothing was sent/);
  assert.deepEqual(await post("x".repeat(MESSAGE_MAX_CHARS)), {
    text: "x".repeat(MESSAGE_MAX_CHARS),
  });

  console.log("viewer-never-types ok");
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
