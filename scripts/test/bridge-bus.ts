/**
 * Unit tests for Bridge's pluggable EventBus (Postgres default + Redis Pub/Sub
 * scale-out) and Tlonix abduco / tmux attach target parsing.
 *
 * Run: npx tsx scripts/test/bridge-bus.ts
 */
import assert from "node:assert/strict";
import {
  createEventBus,
  encodeRespCommand,
  parseEventPayload,
  parseRespFrames,
} from "../../bridge/src/bus";
import {
  attachSessionLabel,
  existingAbducoCommand,
  existingTmuxCommand,
  parseAttachTarget,
} from "@/lib/home-terminal";
import { parseProcMuxEnv } from "@/lib/control-fast-state";
import {
  mergeCensus,
  sanitizeCensus,
  summarizeExternalSessions,
} from "@/lib/agents/session-census";

// 1. Bridge RESP encoding & incremental streaming parser
const sub = encodeRespCommand(["SUBSCRIBE", "fc:state"]);
assert.equal(sub, "*2\r\n$9\r\nSUBSCRIBE\r\n$8\r\nfc:state\r\n");

const msgPayload = JSON.stringify({
  kind: "rawkey",
  u: "user-1",
  tab: "loki-home",
  b: "ls\r",
  ch: "local",
  m: "hetzner-1",
});
const wire =
  "+OK\r\n" +
  `*3\r\n$9\r\nsubscribe\r\n$8\r\nfc:state\r\n:1\r\n` +
  `*3\r\n$7\r\nmessage\r\n$8\r\nfc:state\r\n$${Buffer.byteLength(msgPayload)}\r\n${msgPayload}\r\n`;

// Feed split across arbitrary TCP chunks
const mid = Math.floor(wire.length / 2);
const part1 = parseRespFrames(wire.slice(0, mid));
const part2 = parseRespFrames(part1.rest + wire.slice(mid));
const allFrames = [...part1.frames, ...part2.frames];
assert.equal(part2.rest, "");
assert.equal(allFrames.length, 2);
assert.equal(allFrames[1]?.[0], "message");
const parsedEv = parseEventPayload(allFrames[1]![2]!);
assert.ok(parsedEv && "kind" in parsedEv);
assert.equal(parsedEv.kind, "rawkey");
assert.equal(parsedEv.m, "hetzner-1");

// Malformed payloads rejected cleanly
assert.equal(parseEventPayload("{not json"), null);
assert.equal(parseEventPayload(JSON.stringify({ kind: "rawkey" })), null);

// 2. EventBus factory selects Postgres by default, Redis when configured
const pgBus = createEventBus({ databaseUrl: "postgres://localhost/loki", onEvent: () => {} });
assert.equal(pgBus.kind, "postgres");
const redisBus = createEventBus({
  databaseUrl: "postgres://localhost/loki",
  redisUrl: "redis://localhost:6379",
  onEvent: () => {},
});
assert.equal(redisBus.kind, "redis");

// 3. Tlonix transparent abduco + tmux attach target parsing & census wiring
assert.deepEqual(parseAttachTarget("wise-quasar"), { kind: "zellij", name: "wise-quasar" });
assert.deepEqual(parseAttachTarget("abduco:tlonix-alacritty-42"), {
  kind: "abduco",
  name: "tlonix-alacritty-42",
});
assert.deepEqual(parseAttachTarget("tmux:dev"), { kind: "tmux", name: "dev" });
assert.throws(() => parseAttachTarget("abduco:../evil"));
assert.equal(attachSessionLabel("abduco:tlonix-alacritty-42"), "PTY: alacritty-42");
assert.equal(attachSessionLabel("tmux:dev"), "tmux: dev");
assert.equal(attachSessionLabel("wise-quasar"), "Zellij: wise-quasar");
assert.match(existingAbducoCommand("tlonix-alacritty-42", "/tmp/a.sock"), /^exec abduco -a /);
assert.match(existingTmuxCommand("dev"), /^exec tmux attach-session -t /);

assert.deepEqual(parseProcMuxEnv("TLONIX_PTY_SESSION=tlonix-wezterm-77\0PATH=/usr/bin"), {
  zellijSession: null,
  ptySession: "tlonix-wezterm-77",
  tmux: false,
});

const census = sanitizeCensus({
  readAt: Date.now(),
  sessions: mergeCensus(
    [],
    [{ agentId: "claude", cwd: "/home/g/dev/app", pid: 77, ptySession: "tlonix-wezterm-77" }],
    (c) => c,
  ),
});
const external = summarizeExternalSessions(census?.sessions, [], ["abduco:tlonix-wezterm-77"]);
assert.equal(external[0]?.mode, "attach");
assert.equal(external[0]?.zellijSession, "abduco:tlonix-wezterm-77");

console.log("bridge-bus: ok");
