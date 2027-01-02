import type { TerminalContext } from "@/app/api/terminal/context/route";
import { baseProjectKey, isDerivedRunTab } from "@/lib/run-tab";
import { isShellTab } from "@/lib/shell-session";
import { HOME_TAB_LABEL, isHomeTab } from "@/lib/home-terminal";

/** 2 for a project's first extra session, 3 for the next, in the order the
 *  runner reports them (oldest first), so a number does not jump when the
 *  operator rearranges the strip. */
export function laneNumber(tabs: readonly string[], tab: string): number {
  const base = baseProjectKey(tab);
  const lanes = tabs.filter((t) => isDerivedRunTab(t) && baseProjectKey(t) === base);
  return lanes.indexOf(tab) + 2;
}

/**
 * What an open session is called, on its tab, in the header, in the sidebar
 * and in the session list alike (R112: the sidebar said "Loki" for "Loki 3").
 * What it is for, when somebody said: "Heidi · drills and verb forms". Else
 * its number among the project's sessions, and its branch.
 */
export function openSessionName(
  tab: string,
  tabs: readonly string[],
  projectName: string | null | undefined,
  session?: Pick<TabSession, "title" | "branch">,
): string {
  const project = readableTabName(projectName ?? baseProjectKey(tab));
  const task = sessionTask(project, session?.title);
  if (task) return `${project} · ${task}`;
  const numbered = isDerivedRunTab(tab) && tabs.includes(tab);
  return sessionPlaceName(numbered ? `${project} ${laneNumber(tabs, tab)}` : project, session);
}

/** Every open tab's name on one machine, by the tab in lower case. A name the
 *  person gave it wins. */
export function openSessionNames(
  tabs: readonly string[],
  context: TerminalContext | null | undefined,
  aliases: TabAliases,
  sessions: Readonly<Record<string, TabSession>>,
): Record<string, string> {
  return Object.fromEntries(
    tabs.map((tab) => [
      tab.toLowerCase(),
      aliases[tab] ??
        openSessionName(
          tab,
          tabs,
          context?.tabs.find((t) => t.tab === tab)?.projectName,
          sessions[tab.toLowerCase()],
        ),
    ]),
  );
}
import { sessionToolName } from "@/lib/session-place";
import type { TabAliases } from "./terminal-agent";
import { arrangeTabs, readableTabName, type TabLayout } from "./terminal-tab-order";
import type { TerminalTab } from "./TerminalTabStrip";
import { SESSION_STATUS_DOT } from "./session-status-dot";
import { sessionStatusOf, sessionStatusWords, type SessionFacts } from "@/lib/session-status";
import type { SessionState } from "@/lib/execution-status";
import { sessionPlaceName, sessionTask } from "@/lib/session-list-display";

/** The part of a session-index row the strip draws. */
export type TabSession = {
  title: string | null;
  model: string | null;
  state: SessionState;
  waitingReason?: SessionFacts["waitingReason"];
  activity?: SessionFacts["activity"];
  needsPin?: boolean;
  /** It is open now: an ended session's state says nothing about a tab. */
  live?: boolean;
  folder?: string | null;
  branch?: string | null;
  /** The same words its row in every list has: tool, model, effort, state. */
  line?: string;
};

/**
 * The strip tells the truth about each tab: the project it resolves to (by
 * name, or by pane cwd for generically named tabs) and the agent CLI actually
 * running in it — so "Tab #1 · claude" and "Tab #2 · grok" are distinguishable
 * without clicking through. An operator-chosen name wins over the derived one,
 * and the operator's arrangement (order, pins, grouping) decides the sequence.
 */
export function buildStripTabs(
  tabs: readonly string[],
  context: TerminalContext | null | undefined,
  activeTab: string | null,
  aliases: TabAliases,
  layout: TabLayout,
  /** What the session index knows about each tab: its title, model, state. */
  sessions: Readonly<Record<string, TabSession>> = {},
): TerminalTab[] {
  const projectOf = (tab: string) =>
    context?.tabs.find((t) => t.tab === tab)?.projectName ?? baseProjectKey(tab);
  const pinned = new Set(layout.pinned);
  // A plain shell is not a project's session: it reads "Shell", numbered when
  // there is more than one, in the order the builder reports them.
  const shells = tabs.filter(isShellTab);
  return arrangeTabs(tabs, layout, projectOf).map((tab) => {
    const ctx = context?.tabs.find((t) => t.tab === tab);
    const badge = ctx?.liveAgents.length ? ctx.liveAgents.join("+") : undefined;
    const project = projectOf(tab);
    // A second session of a project is `<project>~<id8>`: a run-id fragment
    // tells nobody anything, so its name says what it is for or its number.
    const session = sessions[tab.toLowerCase()];
    const derived = openSessionName(tab, tabs, project, session);
    const facts = session?.live
      ? { ...session, waitingReason: session.waitingReason ?? null }
      : null;
    const status = facts ? sessionStatusOf(facts) : null;
    const shellLabel = shells.length > 1 ? `Shell ${shells.indexOf(tab) + 1}` : "Shell";
    const label = isHomeTab(tab)
      ? HOME_TAB_LABEL
      : (aliases[tab] ?? (isShellTab(tab) ? shellLabel : derived));
    return {
      id: tab,
      label,
      original: derived,
      badge,
      line: session?.line,
      title:
        [
          session?.title ?? null,
          session?.line ?? badgeNames(badge, undefined),
          facts && !session?.line ? sessionStatusWords(facts) : null,
        ]
          .filter(Boolean)
          .join(" — ") || undefined,
      // Every tab says what its session is doing; without a status yet, the
      // one you are in keeps the plain "this one" dot it always had.
      dot: status ? SESSION_STATUS_DOT[status] : tab === activeTab ? "ui-dot-positive" : undefined,
      status,
      statusWords: facts ? sessionStatusWords(facts) : null,
      pinned: pinned.has(tab),
      group: layout.groupByProject ? project : undefined,
    };
  });
}

/**
 * A tab's badge holds agent IDS ("claude", "claude+codex"); the person reads
 * NAMES. The id reached the view switch and the box ("Message claude…")
 * beside "Terminal" and "Message Claude…" elsewhere (owner, 2026-10-18).
 */
export function badgeNames(
  badge: string | null | undefined,
  roster: readonly { id: string; label: string }[] | undefined,
): string | null {
  if (!badge) return null;
  return badge
    .split("+")
    .map((id) => roster?.find((a) => a.id === id)?.label ?? sessionToolName(id) ?? id)
    .join(" + ");
}

/** The agent a session's header and box name: the live process's badge, or —
 *  before a process is seen — the agent the tab resolves to, so they say
 *  "Claude" rather than nothing and "the agent" (owner, 2026-10-19). */
export function agentName(
  badge: string | null | undefined,
  roster: readonly { id: string; label: string }[] | undefined,
  resolved: string | null,
): string | null {
  return (
    badgeNames(badge, roster) ??
    (resolved ? (roster?.find((a) => a.id === resolved)?.label ?? null) : null)
  );
}
