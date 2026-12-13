/**
 * The plain shell's sealed key lane: the seal itself, what the runner types,
 * and what the web app sends.
 *
 * Runs the real functions: lib/shell-fastlane.ts (seal / open), the runner's
 * desktop/src/main/shell-key-lane.ts with a fake PTY writer, and the web
 * side's lib/shell-key-lane.ts with a fake lookup and a fake publisher. The
 * secret, ids and typed text are made up.
 * Run: npx tsx scripts/test/shell-fastlane.ts
 */
import assert from "node:assert/strict";
import {
  SHELL_FAST_WINDOW_MS,
  decodeShellFastKey,
  deriveShellFastKey,
  encodeShellFastKey,
  openShellKeys,
  sealShellKeys,
} from "@/lib/shell-fastlane";
import {
  createShellSealCache,
  handleShellKeys,
  openShellSealState,
  type ShellSealState,
} from "@/lib/shell-key-lane";
import type { RawKeyEvent } from "@/lib/event-stream-types";
import { SHELL_REFUSALS } from "@/lib/shell-session";
import { runnerTransport } from "../../src/components/terminal/terminal-transport";
import { validateCommand } from "../../desktop/src/main/command-validator";
import {
  deliverRawKey,
  dropShellKey,
  keepShellKey,
  shellTabSealed,
} from "../../desktop/src/main/shell-key-lane";

const SECRET = "fake-secret-for-the-shell-key-lane-test";
const USER = "00000000-0000-4000-8000-00000000000a";
const OTHER_USER = "00000000-0000-4000-8000-00000000000b";
const TAB = "loki-shell-0000abcd";
const OTHER_TAB = "loki-shell-0000ffff";
const AGENT_TAB = "fake-project";
const T0 = 1_800_000_000_000;
const TYPED = "echo made-up-text\r";

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

async function main(): Promise<void> {
  const key = deriveShellFastKey(USER, TAB, SECRET);
  const seal = (over: Partial<Parameters<typeof sealShellKeys>[0]> = {}) =>
    sealShellKeys({ key, userId: USER, tab: TAB, ch: "local", bytes: TYPED, now: T0, ...over });
  const open = (
    sealed: { s: unknown; ts: unknown },
    over: Partial<Parameters<typeof openShellKeys>[0]> = {},
  ) =>
    openShellKeys({
      key,
      userId: USER,
      tab: TAB,
      ch: "local",
      s: sealed.s,
      ts: sealed.ts,
      now: T0,
      seen: new Map(),
      ...over,
    });
  /** The same payload with one bit of its body flipped. */
  const flipped = (s: string, at: number) => {
    const raw = Buffer.from(s, "base64url");
    raw[at < 0 ? raw.length + at : at]! ^= 1;
    return raw.toString("base64url");
  };

  // ── The seal ───────────────────────────────────────────────────────────────
  await check("what is sealed opens to the same bytes", () => {
    const sealed = seal();
    assert.equal(sealed.ts, T0);
    assert.equal(open(sealed), TYPED);
    for (const bytes of ["a", "\x03", "\x1b[A", "ünïcödé ✓", "x".repeat(4000)]) {
      assert.equal(open(seal({ bytes })), bytes);
    }
  });

  await check("the sealed payload does not contain the bytes", () => {
    const { s } = seal();
    assert.equal(s.includes(TYPED), false);
    assert.equal(Buffer.from(s, "base64url").includes(Buffer.from("made-up-text")), false);
  });

  await check("a flipped bit anywhere is refused", () => {
    const sealed = seal();
    const size = Buffer.from(sealed.s, "base64url").length;
    for (const at of [0, 11, 12, Math.floor(size / 2), -17, -16, -1]) {
      assert.equal(open({ ...sealed, s: flipped(sealed.s, at) }), null, `bit at ${at}`);
    }
  });

  await check("another account, tab, channel or timestamp is refused", () => {
    const sealed = seal();
    assert.equal(open(sealed, { userId: OTHER_USER }), null);
    assert.equal(open(sealed, { tab: OTHER_TAB }), null);
    assert.equal(open(sealed, { ch: "cloud" }), null);
    assert.equal(open({ ...sealed, ts: T0 + 1 }), null);
    assert.equal(open(sealed, { key: deriveShellFastKey(USER, OTHER_TAB, SECRET) }), null);
  });

  await check("a payload more than a minute old, or from the future, is refused", () => {
    const sealed = seal();
    assert.equal(SHELL_FAST_WINDOW_MS, 60_000);
    assert.equal(open(sealed, { now: T0 + 60_000 }), TYPED);
    assert.equal(open(sealed, { now: T0 + 61_000 }), null);
    assert.equal(open(sealed, { now: T0 - 60_000 }), TYPED);
    assert.equal(open(sealed, { now: T0 - 61_000 }), null);
  });

  await check("the same payload twice is refused; a fresh one is accepted", () => {
    const seen = new Map<string, number>();
    const first = seal();
    assert.equal(open(first, { seen }), TYPED);
    assert.equal(open(first, { seen }), null, "the replay");
    assert.equal(open(first, { seen, now: T0 + 30_000 }), null, "still inside the window");
    const second = seal();
    assert.notEqual(second.s, first.s, "a fresh IV every time");
    assert.equal(open(second, { seen }), TYPED);
    // Past the window the timestamp refuses it, and the record lets go of it.
    assert.equal(open(first, { seen, now: T0 + 61_000 }), null);
    assert.equal(open(seal({ now: T0 + 61_000 }), { seen, now: T0 + 61_000 }), TYPED);
    assert.equal(seen.size, 1, "old entries are dropped");
  });

  await check("a payload that is not one is refused, never thrown on", () => {
    const sealed = seal();
    for (const s of [
      undefined,
      null,
      7,
      "",
      "x",
      "not base64url!",
      "A".repeat(27),
      "A".repeat(40),
    ]) {
      assert.equal(open({ s, ts: T0 }), null, JSON.stringify(s));
    }
    for (const ts of [undefined, null, "now", Number.NaN, Number.POSITIVE_INFINITY, `${T0}`]) {
      assert.equal(open({ s: sealed.s, ts }), null, JSON.stringify(ts));
    }
  });

  await check("the key is per account and per tab, and stable", () => {
    assert.equal(key.length, 32);
    assert.deepEqual(deriveShellFastKey(USER, TAB, SECRET), key);
    assert.notDeepEqual(deriveShellFastKey(OTHER_USER, TAB, SECRET), key);
    assert.notDeepEqual(deriveShellFastKey(USER, OTHER_TAB, SECRET), key);
    assert.notDeepEqual(deriveShellFastKey(USER, TAB, `${SECRET}-other`), key);
  });

  await check("no secret, no key: it throws and never falls back", () => {
    const before = process.env.AUTH_SECRET;
    try {
      for (const none of [undefined, "", "   "]) {
        assert.throws(() => deriveShellFastKey(USER, TAB, none), /AUTH_SECRET/);
      }
      delete process.env.AUTH_SECRET;
      assert.throws(() => deriveShellFastKey(USER, TAB), /AUTH_SECRET/);
      process.env.AUTH_SECRET = SECRET;
      assert.deepEqual(deriveShellFastKey(USER, TAB), key, "the default is AUTH_SECRET");
    } finally {
      if (before === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = before;
    }
  });

  await check("the key travels as text and comes back only when it is one", () => {
    const fk = encodeShellFastKey(key);
    assert.deepEqual(decodeShellFastKey(fk), key);
    for (const bad of [undefined, null, "", 7, "short", `${fk}A`, fk.slice(1), `${fk.slice(1)}!`]) {
      assert.equal(decodeShellFastKey(bad), null, JSON.stringify(bad));
    }
  });

  // ── The runner: what reaches the PTY ───────────────────────────────────────
  const fk = encodeShellFastKey(key);
  function pty() {
    const writes: [string, string][] = [];
    return {
      writes,
      deliver: (event: Partial<RawKeyEvent>, now = T0, channel: "cloud" | "local" = "local") =>
        deliverRawKey({ kind: "rawkey", u: USER, tab: TAB, ...event } as RawKeyEvent, {
          write: (tab, bytes) => writes.push([tab, bytes]),
          channel,
          now,
        }),
    };
  }

  await check("open_shell carries the key through the runner's command check", () => {
    const valid = validateCommand({ type: "open_shell", payload: { tab: TAB, fk } });
    assert.equal(valid.ok, true);
    assert.deepEqual(valid.ok && valid.command.payload, {
      tab: TAB,
      cols: undefined,
      rows: undefined,
      fk,
    });
    const without = validateCommand({ type: "open_shell", payload: { tab: TAB, fk: 7 } });
    assert.equal(without.ok && "fk" in without.command.payload, false);
  });

  await check("a shell tab with a key types only a payload that opens", () => {
    dropShellKey(TAB);
    assert.equal(keepShellKey(TAB, fk), true);
    assert.equal(shellTabSealed(TAB), true);
    const { writes, deliver } = pty();
    const good = seal();
    deliver({ ch: "local", ...good });
    assert.deepEqual(writes, [[TAB, TYPED]]);

    deliver({ ch: "local", b: "x" });
    deliver({ b: "x" });
    deliver({ ch: "local", b: "x", ...good, s: flipped(good.s, 20) });
    deliver({ ch: "local", ...good }); // the same payload again
    deliver({
      ch: "local",
      s: seal({ key: deriveShellFastKey(OTHER_USER, TAB, SECRET) }).s,
      ts: T0,
    });
    deliver({ ch: "local", ...seal({ now: T0 - 61_000 }) });
    deliver({ ch: "local", ...seal({ userId: OTHER_USER }) });
    deliver({ ch: "cloud", ...seal({ ch: "cloud" }) }); // sealed for the other builder
    deliver({ ch: "local", ...seal() }, T0, "cloud"); // …or arriving at it
    assert.deepEqual(writes, [[TAB, TYPED]], "none of those was typed");

    deliver({ ch: "local", ...seal({ bytes: "ls\r" }) });
    assert.deepEqual(writes, [
      [TAB, TYPED],
      [TAB, "ls\r"],
    ]);
  });

  await check("an agent tab (never a key) types {b} as before", () => {
    const { writes, deliver } = pty();
    deliver({ tab: AGENT_TAB, b: "y" });
    deliver({ tab: AGENT_TAB, b: "\r", ch: "local" });
    deliver({ tab: AGENT_TAB }); // nothing to type
    deliver({ tab: AGENT_TAB, ...seal() }); // not this lane
    assert.deepEqual(writes, [
      [AGENT_TAB, "y"],
      [AGENT_TAB, "\r"],
    ]);
    // An agent's tab is never given a key, whatever the command says.
    assert.equal(keepShellKey(AGENT_TAB, fk), false);
    assert.equal(shellTabSealed(AGENT_TAB), false);
  });

  await check("a shell tab with no key types nothing: not {b}, not a sealed payload", () => {
    dropShellKey(OTHER_TAB);
    assert.equal(shellTabSealed(OTHER_TAB), false);
    const { writes, deliver } = pty();
    deliver({ tab: OTHER_TAB, b: "x" });
    deliver({ tab: OTHER_TAB, b: "x\r", ch: "local" });
    deliver({ tab: OTHER_TAB.toUpperCase(), b: "x" });
    deliver({ tab: OTHER_TAB, ch: "local", ...seal({ tab: OTHER_TAB }) });
    deliver({ tab: OTHER_TAB, b: "x", ch: "local", ...seal({ tab: OTHER_TAB }) });
    assert.deepEqual(writes, [], "nothing reaches a shell without its key");
    // With its key the same tab types a sealed payload, and still no plain {b}.
    const otherKey = deriveShellFastKey(USER, OTHER_TAB, SECRET);
    assert.equal(keepShellKey(OTHER_TAB, encodeShellFastKey(otherKey)), true);
    deliver({ tab: OTHER_TAB, b: "x" });
    deliver({
      tab: OTHER_TAB,
      ch: "local",
      ...seal({ key: otherKey, tab: OTHER_TAB, bytes: "pwd\r" }),
    });
    assert.deepEqual(writes, [[OTHER_TAB, "pwd\r"]]);
    // Once the key is gone (the tab closed), it is back to nothing.
    dropShellKey(OTHER_TAB);
    deliver({ tab: OTHER_TAB, b: "x" });
    assert.deepEqual(writes, [[OTHER_TAB, "pwd\r"]]);
  });

  await check("the key goes when the tab closes; a command without a key seals nothing", () => {
    assert.equal(keepShellKey(OTHER_TAB, undefined), false);
    assert.equal(keepShellKey(OTHER_TAB, "not-a-key"), false);
    assert.equal(shellTabSealed(OTHER_TAB), false);
    assert.equal(keepShellKey(TAB, undefined), true, "a tab already sealed stays sealed");
    dropShellKey(TAB);
    assert.equal(shellTabSealed(TAB), false);
  });

  // ── The web app: what goes on the bus ──────────────────────────────────────
  function bus(sealed: boolean) {
    const published: RawKeyEvent[] = [];
    const asked: string[] = [];
    return {
      published,
      asked,
      send: (data: string) =>
        handleShellKeys({
          userId: USER,
          tab: TAB,
          channel: "local",
          data,
          deps: {
            isSealed: async (userId, tab) => {
              asked.push(`${userId}:${tab}`);
              return sealed;
            },
            publish: async (event) => {
              published.push(event);
            },
            now: () => T0,
            secret: SECRET,
          },
        }),
    };
  }

  await check("a runner that did not say it is sealed: 409, nothing is published", async () => {
    const { published, send } = bus(false);
    assert.deepEqual(await send(TYPED), { status: 409, code: "runner-outdated" });
    assert.deepEqual(published, []);
    assert.match(SHELL_REFUSALS["runner-outdated"], /Update Loki Desktop/);
  });

  await check("a sealed runner gets a sealed payload, without the typed bytes", async () => {
    const { published, send } = bus(true);
    assert.deepEqual(await send(TYPED), { status: 200 });
    assert.equal(published.length, 1);
    const event = published[0]!;
    assert.deepEqual(Object.keys(event).sort(), ["ch", "kind", "s", "tab", "ts", "u"]);
    assert.equal(event.b, undefined);
    assert.equal(JSON.stringify(event).includes("made-up-text"), false);
    assert.equal(event.ts, T0);
    // …and it opens with the tab's key, as the runner will open it.
    assert.equal(open({ s: event.s, ts: event.ts }), TYPED);
    const { writes, deliver } = pty();
    keepShellKey(TAB, fk);
    deliver(event);
    assert.deepEqual(writes, [[TAB, TYPED]]);
    dropShellKey(TAB);
  });

  await check("the open_shell answer decides: sealed, unsealed or not yet", () => {
    const at = new Date(T0);
    assert.equal(openShellSealState(null), "pending");
    assert.equal(openShellSealState({ executedAt: null, result: null }), "pending");
    assert.equal(
      openShellSealState({ executedAt: at, result: { ok: true, sealed: true } }),
      "sealed",
    );
    assert.equal(openShellSealState({ executedAt: at, result: { ok: true } }), "unsealed");
    assert.equal(
      openShellSealState({ executedAt: at, result: { ok: true, sealed: "yes" } }),
      "unsealed",
    );
    assert.equal(
      openShellSealState({ executedAt: at, result: { ok: false, sealed: true } }),
      "unsealed",
    );
    assert.equal(openShellSealState({ executedAt: at, result: null }), "unsealed");
  });

  await check("the answer is remembered per tab once it is final", async () => {
    const mine = `${USER}:${TAB}`;
    const states: Record<string, ShellSealState> = {
      [mine]: "pending",
      [`${USER}:${OTHER_TAB}`]: "unsealed",
    };
    let lookups = 0;
    const isSealed = createShellSealCache(async (userId, tab) => {
      lookups += 1;
      return states[`${userId}:${tab}`] ?? "pending";
    });
    assert.equal(await isSealed(USER, TAB), false);
    assert.equal(await isSealed(USER, TAB), false);
    assert.equal(lookups, 2, "not yet answered is asked again");
    states[mine] = "sealed";
    assert.equal(await isSealed(USER, TAB), true);
    states[mine] = "unsealed";
    assert.equal(await isSealed(USER, TAB), true);
    assert.equal(lookups, 3, "sealed is remembered");
    assert.equal(await isSealed(USER, OTHER_TAB), false);
    states[`${USER}:${OTHER_TAB}`] = "sealed";
    assert.equal(await isSealed(USER, OTHER_TAB), false);
    assert.equal(lookups, 4, "so is unsealed");
    assert.equal(await isSealed(OTHER_USER, TAB), false, "per account as well as per tab");
    assert.equal(lookups, 5);
  });

  // ── The screen: told why a key was refused ─────────────────────────────────
  await check("the transport reports a refused key's code, and a key that was taken", async () => {
    const original = globalThis.fetch;
    const results: (string | null)[] = [];
    let locked = 0;
    const transport = runnerTransport(TAB, "local", {
      onLocked: () => {
        locked += 1;
      },
      onKeyResult: (refusal) => results.push(refusal),
    });
    const answer = (status: number, body: unknown) => {
      globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
    };
    try {
      answer(409, { error: SHELL_REFUSALS["runner-outdated"], code: "runner-outdated" });
      await assert.rejects(transport.sendKey("x"), /409/);
      assert.deepEqual(results, ["runner-outdated"]);
      answer(200, { ok: true });
      await transport.sendKey("x");
      assert.deepEqual(results, ["runner-outdated", null]);
      answer(403, { error: SHELL_REFUSALS.locked, code: "locked" });
      await assert.rejects(transport.sendKey("x"), /403/);
      assert.equal(locked, 1);
      answer(409, "not json at all");
      await assert.rejects(transport.sendKey("x"), /409/);
      assert.deepEqual(results, ["runner-outdated", null], "no code, nothing to say");
      assert.equal(locked, 1);
    } finally {
      globalThis.fetch = original;
    }
  });

  console.log(`\nshell fastlane: ${passed} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
