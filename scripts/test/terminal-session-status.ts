/**
 * One status per session. On 2 Jan 2027 the same Claude session was Ready,
 * Live, Needs you, "Nothing needs you" and Idle for 17 h at one moment, and
 * the Terminal counted one open session while New session counted two. Every
 * label now reads the session index's row through lib/session-status; this
 * puts one row through every place that names it and compares.
 *
 * Run: npx tsx scripts/test/terminal-session-status.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WideSessionHeader } from "@/components/terminal/WideSessionHeader";
import { buildStripTabs } from "@/components/terminal/terminal-strip-tabs";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import type { SessionState, SessionWaitingReason } from "@/lib/execution-status";
import { AI_TOOL_NAMES, projectSessionRows } from "@/lib/project-sessions";
import { buildSessionIndex } from "@/lib/session-index";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sessionNow } from "@/lib/session-now";
import { sessionRowWords } from "@/lib/session-row";
import {
  openSessionTabs,
  sessionStatusOf,
  sessionStatusWords,
  SESSION_STATUS_WORDS,
} from "@/lib/session-status";
import { machineStatusOf, sessionLine } from "@/lib/status/model";
import { orderSessions, isNewsworthy } from "@/lib/terminal-session-status";

const now = Date.parse("2027-01-02T12:00:00Z");
const TAB = "solon~0a1b2c3d";
const quietSince = new Date(now - 17 * 3_600_000).toISOString();

/** One open Claude session, as its machine reports it. */
function rowOf(over: {
  state: SessionState;
  waitingReason?: SessionWaitingReason;
  stalled?: boolean;
}): SessionIndexRow {
  const [record] = buildSessionIndex({
    now,
    runs: [],
    snapshots: [
      {
        channel: "cloud",
        observedAt: new Date(now),
        openTabs: [TAB],
        panes: [{ tab: TAB, paneIndex: 0, agentCli: "claude", lastOutputAt: quietSince } as never],
      },
    ],
  });
  return {
    ...record!,
    providerAuth: "signed in",
    openUrl: null,
    state: over.state,
    waitingReason: over.waitingReason ?? null,
    activity:
      over.state === "working"
        ? { startedAt: null, lastActivityAt: null, lastAction: null, stalled: !!over.stalled }
        : null,
  };
}

const cases: [Parameters<typeof rowOf>[0], string][] = [
  [{ state: "idle" }, "Idle"],
  [{ state: "done" }, "Finished"],
  [{ state: "working" }, "Working"],
  [{ state: "working", stalled: true }, "Stalled"],
  [{ state: "waiting", waitingReason: "permission" }, "Needs you: approval"],
  [{ state: "waiting", waitingReason: "question" }, "Needs you: an answer"],
  [{ state: "waiting", waitingReason: "limit" }, "AI usage ran out"],
  [{ state: "waiting", waitingReason: "ci" }, "Working"],
];
for (const [facts, words] of cases) {
  const row = rowOf(facts);
  const where = `${facts.state}/${facts.waitingReason ?? "-"}`;
  assert.equal(sessionStatusWords(row), words, where);

  // The sidebar, the phone's list and the pick list.
  assert.ok(sessionRowWords(row, "UTC", now).meta.includes(words), `${where}: the row`);

  // The tab, and through it the header on a phone and on a wide screen.
  const [tab] = buildStripTabs(
    [TAB],
    null,
    TAB,
    {},
    { order: [], pinned: [], groupByProject: false },
    {
      [TAB]: { ...row, title: null, live: true },
    },
  );
  assert.equal(tab!.statusWords, words, `${where}: the tab`);
  assert.equal(tab!.status, sessionStatusOf(row), `${where}: the tab's dot`);
  const header = renderToStaticMarkup(
    React.createElement(WideSessionHeader, {
      title: "Solon",
      where: "",
      state: "live",
      status: tab!.status,
      statusWords: tab!.statusWords,
      bar: null,
    }),
  );
  assert.ok(header.includes(words), `${where}: the header says ${header}`);
  assert.doesNotMatch(header, /\bLive\b|\bReady\b/, `${where}: connected is not a status`);

  // The side pane says what it needs only when it needs something.
  const { needs } = sessionNow(row, now);
  if (words.startsWith("Needs you")) assert.ok(needs, `${where}: what it needs`);
  if (words === "Idle" || words === "Finished") assert.equal(needs, null, where);

  // The project's page: the same word, with how long when it is idle.
  const rows = projectSessionRows({
    sessions: [row],
    projectKeys: ["solon"],
    aiToolNames: AI_TOOL_NAMES,
    machineNames: { cloud: "Loki Cloud", local: "Laptop", byId: {} } as never,
    now,
    timeZone: "UTC",
  } as never);
  assert.ok(rows[0]!.state.startsWith(words), `${where}: the project page says ${rows[0]!.state}`);

  // Compute and the machine's page, from the index's word and not their own.
  const machine = machineStatusOf(
    {
      channel: "cloud",
      observedAt: new Date(now),
      runnerVersion: null,
      machine: null,
      powerSource: null,
      panes: [{ tab: TAB, agentCli: "claude", lastOutputAt: quietSince }],
      aiTools: null,
    },
    { connected: true, now: new Date(now), indexed: new Map([[TAB, row]]) },
  );
  assert.ok(sessionLine(machine.sessions[0]!, null).startsWith(words), `${where}: Compute`);
}

// One count: the machine's own terminal and shells are not sessions.
const openTabs = ["loki-home", "loki-shell-0123abcd", TAB];
assert.deepEqual(openSessionTabs(openTabs), [TAB]);
const launch = buildLaunchMachine({
  id: "cloud",
  connected: true,
  allowed: true,
  turnedOn: ["claude"],
  now,
  snapshot: { channel: "cloud", observedAt: new Date(now), openTabs },
});
const index = buildSessionIndex({
  now,
  runs: [],
  snapshots: [{ channel: "cloud", observedAt: new Date(now), openTabs, panes: [] }],
});
assert.equal(launch.sessionCount, index.filter((s) => s.liveness === "live_pty").length);

// Nobody else words a session's state.
for (const file of [
  "src/components/terminal/TerminalMobileHeader.tsx",
  "src/components/terminal/WideSessionHeader.tsx",
  "src/components/terminal/TerminalWideShell.tsx",
  "src/components/terminal/SessionNowLine.tsx",
  "src/components/terminal/SessionRow.tsx",
  "src/components/terminal/SessionDetails.tsx",
]) {
  const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  for (const word of [...Object.values(SESSION_STATUS_WORDS), "Ready", "Live", "Nothing needs you"])
    assert.ok(!new RegExp(`["'>]${word}["'.<]`).test(src), `${file} has its own "${word}"`);
}

// What is news, and the order on the phone.
assert.ok(isNewsworthy("working", "done"));
assert.ok(isNewsworthy("working", "needs-you"));
assert.ok(isNewsworthy("idle", "needs-you"));
assert.ok(isNewsworthy("working", "failed"));
assert.ok(!isNewsworthy("idle", "working"));
assert.ok(!isNewsworthy("done", "done"));
assert.ok(!isNewsworthy(undefined, "needs-you"), "the first report is never news");
const tabs = [
  { id: "loki-2", status: "idle" as const },
  { id: "loki-3", status: null },
  { id: "kivvi", status: "needs-you" as const },
  { id: "loki-4", status: "idle" as const },
  { id: "bias", status: "working" as const },
  { id: "loki-5", status: "idle" as const },
  { id: "solon", status: "done" as const },
  { id: "loki-6", status: "idle" as const },
];
const { first, quiet } = orderSessions(tabs, "loki-4");
assert.equal(first.map((t) => t.id).join(","), "kivvi,bias,solon,loki-4");
assert.equal(quiet.length, 4);
const few = orderSessions([tabs[0]!, tabs[2]!], null);
assert.deepEqual([few.first.map((t) => t.id).join(","), few.quiet.length], ["kivvi,loki-2", 0]);

console.log("one status per session: ok");
