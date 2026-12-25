/** Updating Loki Desktop from Loki: which installation does it itself, and which answers a page may show. */
import assert from "node:assert/strict";
import { MACHINES_COPY } from "../../src/config/machines";
import {
  UPDATES_FROM,
  canBeAsked,
  howItUpdates,
  readUpdateAnswer,
  type UpdateAnswer,
} from "../../src/lib/machines/app-update";
import { FLEET_RUNNER_RELEASES } from "../../src/config/changelog";
import { computeFound } from "../../src/lib/compute/is-that-everything";
import { validateCommand } from "../../desktop/src/main/command-validator";
import { updateApp } from "../../desktop/src/main/app-update-hook";

async function main() {
  assert.deepEqual(howItUpdates("exe"), { itself: true, password: false });
  assert.deepEqual(howItUpdates("appimage"), { itself: true, password: false });
  assert.deepEqual(howItUpdates("deb"), { itself: true, password: true });
  assert.deepEqual(howItUpdates("dmg"), { itself: false, why: "mac" });
  assert.deepEqual(howItUpdates("unknown"), { itself: false, why: "system" });

  assert.equal(canBeAsked("0.8.92"), false);
  assert.equal(canBeAsked(UPDATES_FROM), true);
  assert.ok(FLEET_RUNNER_RELEASES.some((r) => r.version === UPDATES_FROM));

  const answers: UpdateAnswer[] = [
    { state: "current" },
    { state: "installing", version: "0.9.0" },
    { state: "password", version: "0.9.0" },
    { state: "busy", working: 2 },
    { state: "by-hand", why: "mac" },
  ];
  for (const a of answers) {
    assert.deepEqual(readUpdateAnswer(JSON.stringify(a)), a);
    assert.ok(MACHINES_COPY.appUpdate.said(a, "Laptop").length > 10);
  }
  for (const wrong of [
    undefined,
    "",
    "null",
    "{",
    '{"state":"gone"}',
    '{"state":"installing"}',
    '{"state":"installing","version":"<b>"}',
    '{"state":"busy","working":0}',
  ])
    assert.equal(readUpdateAnswer(wrong), null, String(wrong));

  // Only a real `true` goes on over working sessions; nothing else travels.
  const sent = validateCommand({ type: "app_update", payload: { anyway: "yes", url: "http://x" } });
  assert.ok(sent.ok);
  assert.deepEqual(sent.command, { type: "app_update", payload: { anyway: false } });
  // A runner that is not the app has nothing to replace.
  assert.deepEqual((await updateApp(true)).answer, { state: "by-hand", why: "system" });

  const card = (name: string, over = {}) => ({ name, about: { key: name }, tools: [], ...over });
  const view = {
    computer: card("Laptop", {
      tools: [
        { label: "Claude Code", tone: "positive", on: true },
        { label: "Grok", tone: "warning", on: true },
      ],
    }),
    others: [card("Desk"), card("Box", { server: true })],
    servers: { connected: false },
    typedServers: [],
  } as unknown as Parameters<typeof computeFound>[0];
  const found = computeFound(view);
  assert.deepEqual(found.computers, ["Laptop", "Desk"]);
  assert.deepEqual(found.servers, ["Box"]);
  assert.deepEqual(found.ai, ["Claude Code"]);
  assert.notEqual(found.mark, computeFound({ ...view, others: [] }).mark, "one gone: asked again");
  console.log("app-update: ok");
}
void main();
