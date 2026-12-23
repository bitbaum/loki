/**
 * Every in-app link the redesign's rules build leads to a page that exists.
 *
 * WHY THIS EXISTS
 *
 * The Inbox's list linked each visitor report and suggested fix to
 * `/feedback/<id>`. There is no page per report (one opens on the Feedback
 * page, `?focus=<id>`), so every such line of the Inbox led to "This page
 * doesn't exist". Its own test asserted the address's SHAPE, which the wrong
 * address had. Here each link is checked against the list of real routes.
 *
 * Run: npx tsx scripts/test/links-are-real-pages.ts
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { REDIRECTS } from "../../src/config/redirects";
import { systemLines } from "../../src/lib/activity-system-lines";
import { safeCallbackUrl } from "../../src/lib/auth/callback-url";
import { composeInboxList, failedRunItems } from "../../src/lib/inbox/list";
import { morningBrief } from "../../src/lib/inbox/morning-brief";
import { finalCta, startAction } from "../../src/lib/public-story";
import { signInAgainHref } from "../../src/lib/session-expired";
import { buildPaletteEntries } from "../../src/components/shell/palette-entries";
import { isRealPage } from "./lib/real-route";

const links: Array<[string, string]> = [];
const add = (from: string, href: string | null | undefined) => {
  // A link to another site (Bots on OrangeCat) is not an in-app link.
  if (href && !/^https?:\/\//.test(href)) links.push([from, href]);
};

// The helper itself: a real page, a page with a parameter, and the address that started this.
assert.equal(isRealPage("/inbox"), true);
assert.equal(isRealPage("/inbox/reports?project=loki&focus=abc"), true);
assert.equal(isRealPage("/projects/11111111-1111-4111-8111-111111111111/watch?run=1"), true);
assert.equal(isRealPage("/feedback/11111111-1111-4111-8111-111111111111"), false);
assert.equal(isRealPage("/no-such-page"), false);
assert.equal(isRealPage("/"), true);
assert.equal(isRealPage("/admin"), true);
assert.equal(isRealPage("/admin/people#sign-ups"), true);
assert.equal(isRealPage("/administrator"), false);
assert.equal(isRealPage("https://example.com/inbox"), false);

const now = Date.parse("2026-12-11T09:00:00Z");
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

// The Inbox's list: every line it composes, and the failed-run lines.
const failed = failedRunItems(
  [
    {
      id: "r1",
      projectKey: "loki",
      adapter: "claude",
      intent: "custom",
      state: "closed",
      outcome: "timeout",
      startedAt: new Date(now - 3_600_000),
      finishedAt: new Date(now - 3_000_000),
      payload: null,
      summary: null,
    },
  ] as never,
  (name: string) => name,
);
for (const item of failed) add("a failed run in the Inbox", item.href);
assert.ok(failed.length > 0, "the failed-run line was made");

// The loader's own links are written in src/lib/inbox/list-load.ts; read them from there.
const loader = readFileSync(join(__dirname, "../../src/lib/inbox/list-load.ts"), "utf8");
for (const m of loader.matchAll(/href: "([^"]+)"/g)) add("the Inbox loader", m[1]);
const feedbackLink = /`(\/inbox\/reports\?project=)\$\{[^}]+\}(&focus=)\$\{[^}]+\}`/.exec(loader);
assert.ok(feedbackLink, "a report opens on the Reports page with ?project and &focus");
add("a report in the Inbox", `${feedbackLink[1]}loki${feedbackLink[2]}abc`);
const composed = composeInboxList({
  now,
  clock,
  items: failed.map((item) => ({ ...item })),
});
for (const group of composed.recent) for (const row of group.rows) add("an Inbox row", row.href);

// The morning brief: each line opens where you act.
for (const line of morningBrief({
  overnight: { succeeded: 2, failed: 1, other: 0 },
  needsYou: { top: { label: "Loki: a run failed", href: failed[0]!.href }, total: 2 },
  status: {
    readAt: new Date(now).toISOString(),
    viewer: "owner",
    machines: [
      {
        channel: "local",
        name: "g-latitudee7470",
        on: true,
        takesWork: true,
        lastSeen: new Date(now).toISOString(),
        runnerVersion: null,
        power: null,
        load1: null,
        memoryFreeMb: null,
        memoryTotalMb: null,
        cores: null,
        disk: null,
        swap: null,
        stopped: [],
        care: [{ id: "disk", level: "bad", text: "Disk 97% full" }],
        sessions: [],
        aiTools: null,
      },
    ],
  } as never,
  clock,
})) {
  add(`the brief's ${line.id} line`, line.href);
}

// What Loki did by itself, in Activity.
for (const line of systemLines({
  sinceMs: now - 86_400_000,
  watchdog: [{ id: "e1", at: new Date(now - 60_000), action: "resumed", text: "R12: resumed." }],
  machines: [
    {
      name: "Loki Cloud",
      stopped: [{ tab: "loki~1", why: "not-answering", at: new Date(now - 120_000).toISOString() }],
    },
  ],
})) {
  add(`Activity's ${line.kind} line`, line.href);
}

// Search: sessions, machines and Inbox lines.
for (const entry of buildPaletteEntries({
  agentPrompts: [],
  projects: [{ id: "p1", name: "loki" }],
  machines: [
    {
      channel: "local",
      name: "g-latitudee7470",
      on: true,
      takesWork: true,
      sessions: [{ tab: "loki~1", label: "Redesign", state: "working", aiTool: "claude" }],
    },
  ],
  inbox: [],
})) {
  add(`search's ${entry.kind} row "${entry.label}"`, entry.href);
}

// Signed-out pages: the one action, the closing block, the way back after an expired session.
for (const open of [true, false]) {
  add("the public start action", startAction(open).href);
  add("the closing block", finalCta(open, { title: "", note: "", cta: "" }).href);
}
add("sign in again", signInAgainHref("/sign-in", { pathname: "/terminal", search: "?tab=x" }));
add("the landing after sign-in", safeCallbackUrl(null, "/loki"));
// Where an old address goes must itself be a page.
for (const row of REDIRECTS) add(`the redirect from ${row.from}`, row.to);

// Every link written out in the source (href="/…", href: "/…"): a typo or a
// page that was removed shows up here.
const NOT_YET: Record<string, string> = {
  "/memory/all": "an example in a comment of components/ui/section-heading.tsx",
};
{
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.tsx?$/.test(name)) continue;
      const text = readFileSync(p, "utf8");
      for (const m of text.matchAll(
        /href[=:]\s*\{?\s*["'`](\/[A-Za-z0-9_\-/]*)(?:[?#][^"'`]*)?["'`]/g,
      )) {
        const href = m[1]!;
        // Not pages: Loki's API, and files served as they are (/sw.js, /rss.xml).
        if (href.startsWith("/api/") || /\.[a-z0-9]{2,5}$/.test(href)) continue;
        if (href in NOT_YET) continue;
        add(`a link written in ${relative(join(__dirname, "../.."), p)}`, href);
      }
    }
  };
  walk(join(__dirname, "../../src"));
}
for (const href of Object.keys(NOT_YET)) {
  assert.equal(isRealPage(href), false, `${href} is a page now: take it off the NOT_YET list`);
}

const dead = links.filter(([, href]) => !isRealPage(href));
assert.deepEqual(
  dead,
  [],
  `links that lead to no page:\n${dead.map(([from, href]) => `  ${from} → ${href}`).join("\n")}`,
);
assert.ok(links.length >= 300, `enough links were checked (${links.length})`);
console.log(`✓ ${links.length} in-app links lead to real pages`);
