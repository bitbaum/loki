/**
 * A builder's "shell started / ended" report: which reports are taken and what
 * is stored from them (src/lib/shell-event.ts).
 *
 * Calls the decision and the handler with fake rows, a fake limiter and a fake
 * audit writer; no server and no database.
 * Run: npx tsx scripts/test/shell-event.ts
 */
import assert from "node:assert/strict";
import type { ShellAuditInput } from "@/db/queries/shell-audit-events";
import {
  SHELL_EVENT_OPEN_WINDOW_MS,
  acceptShellEvent,
  handleShellEvent,
  type PriorShellEvent,
  type ShellEventBody,
  type ShellEventDeps,
} from "@/lib/shell-event";

const USER = "00000000-0000-4000-8000-00000000000a";
const TAB = "loki-shell-0000abcd";
const OTHER_TAB = "loki-shell-0000ffff";
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

const row = (event: string, agoMs: number, tab: string = TAB): PriorShellEvent => ({
  event,
  tab,
  at: new Date(NOW - agoMs),
});
const report = (over: Partial<ShellEventBody> = {}): ShellEventBody => ({
  tab: TAB,
  event: "started",
  channel: "local",
  host: "fake-host.local",
  user: "fake_user",
  ...over,
});

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

async function main(): Promise<void> {
  // ── The decision ───────────────────────────────────────────────────────────
  await check("no open row for the tab: refused", () => {
    assert.deepEqual(acceptShellEvent([], report(), NOW), { ok: false });
    assert.deepEqual(acceptShellEvent([], report({ event: "ended" }), NOW), { ok: false });
    // An open row for a different tab does not count.
    assert.deepEqual(acceptShellEvent([row("open", 1000, OTHER_TAB)], report(), NOW), {
      ok: false,
    });
    // Rows that are not `open` do not count either.
    assert.deepEqual(acceptShellEvent([row("unlock", 1000), row("close", 500)], report(), NOW), {
      ok: false,
    });
  });

  await check("opened 13 hours ago: refused; just inside 12 hours: taken", () => {
    assert.deepEqual(acceptShellEvent([row("open", 13 * HOUR)], report(), NOW), { ok: false });
    assert.deepEqual(
      acceptShellEvent([row("open", SHELL_EVENT_OPEN_WINDOW_MS + 1)], report(), NOW),
      { ok: false },
    );
    assert.equal(
      acceptShellEvent([row("open", SHELL_EVENT_OPEN_WINDOW_MS)], report(), NOW).ok,
      true,
    );
    // A timestamp may be a number as well as a Date.
    assert.equal(
      acceptShellEvent([{ event: "open", tab: TAB, at: NOW - HOUR }], report(), NOW).ok,
      true,
    );
  });

  await check("open, then started: taken, with the builder's detail", () => {
    assert.deepEqual(acceptShellEvent([row("open", 1000)], report(), NOW), {
      ok: true,
      detail: { source: "builder", host: "fake-host.local", user: "fake_user", exitCode: null },
    });
  });

  await check("a second started: refused", () => {
    assert.deepEqual(acceptShellEvent([row("started", 500), row("open", 1000)], report(), NOW), {
      ok: false,
    });
  });

  await check("ended after started: taken once, then refused", () => {
    const afterStart = [row("started", 500), row("open", 1000)];
    const first = acceptShellEvent(afterStart, report({ event: "ended", exitCode: 0 }), NOW);
    assert.deepEqual(first, {
      ok: true,
      detail: { source: "builder", host: "fake-host.local", user: "fake_user", exitCode: 0 },
    });
    const afterEnd = [row("ended", 100), ...afterStart];
    assert.deepEqual(acceptShellEvent(afterEnd, report({ event: "ended" }), NOW), { ok: false });
    assert.deepEqual(acceptShellEvent(afterEnd, report({ event: "started" }), NOW), { ok: false });
  });

  await check("an event that is neither started nor ended, or not a shell tab: refused", () => {
    const opened = [row("open", 1000)];
    assert.deepEqual(
      acceptShellEvent(opened, report({ event: "open" as unknown as "started" }), NOW),
      { ok: false },
    );
    assert.deepEqual(acceptShellEvent([row("open", 1000, "loki")], report({ tab: "loki" }), NOW), {
      ok: false,
    });
  });

  await check("host and user that do not look like names are stored as null", () => {
    const opened = [row("open", 1000)];
    for (const bad of ["two words", "line\nbreak", "<script>", "", "a".repeat(61), "semi;colon"]) {
      const verdict = acceptShellEvent(opened, report({ host: bad, user: bad }), NOW);
      assert.equal(verdict.ok, true);
      if (verdict.ok) {
        assert.equal(verdict.detail.host, null, `host ${JSON.stringify(bad)}`);
        assert.equal(verdict.detail.user, null, `user ${JSON.stringify(bad)}`);
      }
    }
    const missing = acceptShellEvent(opened, report({ host: undefined, user: null }), NOW);
    assert.equal(missing.ok && missing.detail.host, null);
    assert.equal(missing.ok && missing.detail.user, null);
  });

  await check("the exit code is clamped to [-255, 65535]", () => {
    const opened = [row("open", 1000)];
    const exit = (exitCode: number | null | undefined) => {
      const verdict = acceptShellEvent(opened, report({ event: "ended", exitCode }), NOW);
      assert.equal(verdict.ok, true);
      return verdict.ok ? verdict.detail.exitCode : undefined;
    };
    assert.equal(exit(1e9), 65535);
    assert.equal(exit(-1e9), -255);
    assert.equal(exit(137), 137);
    assert.equal(exit(1.9), 1);
    assert.equal(exit(Number.NaN), null);
    assert.equal(exit(null), null);
    assert.equal(exit(undefined), null);
  });

  // ── The handler, with its database and limiter faked ───────────────────────
  function fakes(prior: PriorShellEvent[], allow = true) {
    const written: ShellAuditInput[] = [];
    const asked: { userId: string; tab: string }[] = [];
    const deps: ShellEventDeps = {
      allow: () => allow,
      listPrior: async (userId, tab) => {
        asked.push({ userId, tab });
        return prior;
      },
      record: async (input) => {
        written.push(input);
      },
      now: () => NOW,
    };
    return { deps, written, asked };
  }

  await check("a token caller's report for a tab with no open row writes no row", async () => {
    const { deps, written, asked } = fakes([]);
    const res = await handleShellEvent({ userId: USER, body: report(), deps });
    assert.equal(res.status, 404);
    assert.deepEqual(res.json, { error: "Not found" });
    assert.deepEqual(written, []);
    assert.deepEqual(asked, [{ userId: USER, tab: TAB }]);
  });

  await check("a report for an opened tab writes one row, with cleaned detail", async () => {
    const { deps, written } = fakes([row("open", 1000)]);
    const res = await handleShellEvent({
      userId: USER,
      body: report({ host: "bad host", exitCode: 1e9 }),
      deps,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(written, [
      {
        userId: USER,
        event: "started",
        channel: "local",
        tab: TAB,
        detail: { source: "builder", host: null, user: "fake_user", exitCode: 65535 },
      },
    ]);
  });

  await check("a repeat of a report already on the trail writes no row", async () => {
    const { deps, written } = fakes([row("started", 500), row("open", 1000)]);
    const res = await handleShellEvent({ userId: USER, body: report(), deps });
    assert.equal(res.status, 404);
    assert.deepEqual(written, []);
  });

  await check("over the rate limit: 429, nothing read, nothing written", async () => {
    const { deps, written, asked } = fakes([row("open", 1000)], false);
    const res = await handleShellEvent({ userId: USER, body: report(), deps });
    assert.equal(res.status, 429);
    assert.deepEqual(written, []);
    assert.deepEqual(asked, []);
  });

  await check("a tab that is not a shell: 400, nothing written", async () => {
    const { deps, written, asked } = fakes([row("open", 1000, "loki")]);
    const res = await handleShellEvent({ userId: USER, body: report({ tab: "loki" }), deps });
    assert.equal(res.status, 400);
    assert.deepEqual(written, []);
    assert.deepEqual(asked, []);
  });

  console.log(`\nshell event: ${passed} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
