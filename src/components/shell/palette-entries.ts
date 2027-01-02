import { NAV_ITEMS, PRIVATE_NAV_ITEMS, SIDEBAR_PLACES, type NavItem } from "@/config/navigation";
import { CATEGORY_META, PROMPT_TEMPLATES, type PromptTemplate } from "@/config/prompt-library";
import type { AgentPrompt } from "@/app/api/prompts/agent/route";
import { fleetSurfaceHref } from "@/lib/fleet-context";
import { projectTitle } from "@/lib/project-display";
import { machineNameFor, machineNamesFrom } from "@/lib/machine-name";
import { AI_TOOL_NAMES } from "@/lib/project-sessions";
import { SESSION_STATUS_WORDS } from "@/lib/session-status";
import { rankByQuery, searchHits, TEXT_SPEC, type Range, type SearchSpec } from "@/lib/search";

export type PaletteEntry =
  | { kind: "agent-prompt"; key: string; label: string; sub: string; icon: string; href: string }
  | { kind: "prompt-template"; key: string; label: string; sub: string; icon: null; href: string }
  | { kind: "nav"; key: string; label: string; sub: string; icon: null; href: string }
  | { kind: "project"; key: string; label: string; sub: string; icon: null; href: string }
  // Sessions, machines and what waits in the Inbox (redesign PRD 6.2, sheet
  // `u-search-*`): read from the same status and Inbox list the rest of the
  // app reads, so a search result cannot say another state than its screen.
  | { kind: "session"; key: string; label: string; sub: string; icon: null; href: string }
  | { kind: "machine"; key: string; label: string; sub: string; icon: null; href: string }
  | { kind: "inbox"; key: string; label: string; sub: string; icon: null; href: string }
  // Composer (Loki Phase 1): hand typed words to an agent as a task, and the
  // project picker shown when the command is project-ambiguous ("ask when
  // ambiguous"). Offered LAST and never on Enter by default: the box is
  // opened by a magnifier, and a search that started a build on Enter was a
  // build nobody meant (audit, 2026-11-12).
  | { kind: "run-command"; key: string; label: string; sub: string; icon: null; href: null }
  | {
      kind: "pick-project";
      key: string;
      label: string;
      sub: string;
      icon: null;
      href: null;
      projectName: string;
    };

/** A row as the palette shows it: the entry, plus where the query landed in its label. */
export type PaletteRow = PaletteEntry & { labelMatches?: readonly Range[] };

export type UserProjectLite = {
  id: string;
  name: string;
  title?: string | null;
  description?: string | null;
  liveUrl?: string | null;
  isActive?: boolean;
};

export const PALETTE_RESULT_LIMIT = 60;

/** Pages in the order the sidebar shows them, then every other page (Cmd-K reaches them all). */
function navInSidebarOrder(): NavItem[] {
  const seen = new Set<string>();
  const ordered: NavItem[] = [];
  for (const item of [...SIDEBAR_PLACES, ...PRIVATE_NAV_ITEMS, ...NAV_ITEMS]) {
    if (!item.active || seen.has(item.id)) continue;
    seen.add(item.id);
    ordered.push(item);
  }
  return ordered;
}

/** "https://www.xhiva.art/" → "xhiva.art"; null when the project has no site. */
function siteHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Everything the palette can offer, in its default order: the pages first, in
 * the sidebar's order, then the projects, then prompts.
 *
 * Pages lead because with nothing typed the list is a map of the app; the
 * projects (40-odd) used to come first and pushed every page past the row
 * limit, so Activity, Prompts or Settings never showed (audit, 2026-11-12).
 * A project row says what a person knows it by (its title, its site), not
 * the server folder it lives in. Switching a project's agent is not here:
 * it is done on the project's own screen, where the agent is visible.
 */
export function buildPaletteEntries(input: {
  agentPrompts: AgentPrompt[] | null | undefined;
  projects: UserProjectLite[] | null | undefined;
  /** The status model's machines; absent while not read. */
  machines?: readonly PaletteMachine[] | null;
  /** The Inbox's rows; absent while not read. */
  inbox?: readonly PaletteInboxRow[] | null;
}): PaletteEntry[] {
  const agent = (input.agentPrompts ?? [])
    .filter((p) => p.style !== "internal")
    .map<PaletteEntry>((p) => ({
      kind: "agent-prompt",
      key: `agent:${p.key}`,
      label: p.label,
      sub: `Prompt · ${p.category}`,
      icon: p.icon,
      href: `/prompts?template=${encodeURIComponent(p.key)}`,
    }));
  const templates = PROMPT_TEMPLATES.map<PaletteEntry>((t: PromptTemplate) => ({
    kind: "prompt-template",
    key: `template:${t.id}`,
    label: t.name,
    sub: `Template · ${CATEGORY_META[t.category].label}`,
    icon: null,
    href: `/prompts?template=${encodeURIComponent(t.id)}`,
  }));
  const nav = navInSidebarOrder().map<PaletteEntry>((n: NavItem) => ({
    kind: "nav",
    key: `nav:${n.id}`,
    label: n.label,
    sub: `Page · ${n.description}`,
    icon: null,
    href: n.href,
  }));
  const active = (input.projects ?? []).filter((p) => p.isActive !== false && p.name);
  const projectEntries = active.map<PaletteEntry>((p) => {
    const host = siteHost(p.liveUrl);
    return {
      kind: "project",
      key: `project:${p.id}`,
      label: projectTitle(p),
      sub: host ? `Project · ${host}` : "Project",
      icon: null,
      href: fleetSurfaceHref("profile", p.name),
    };
  });
  return [
    ...nav,
    ...projectEntries,
    ...liveEntries(input.machines ?? [], input.inbox ?? []),
    ...agent,
    ...templates,
  ];
}

export type PaletteMachine = {
  channel: string;
  name: string | null;
  on: boolean;
  takesWork: boolean;
  sessions: ReadonlyArray<{
    tab: string;
    label: string | null;
    state: "working" | "idle" | "waiting" | "unknown";
    aiTool: string | null;
  }>;
};
export type PaletteInboxRow = {
  id: string;
  who: string;
  text: string;
  age: string;
  href: string;
  groupLabel: string;
};

/** The Inbox's list as search rows: the last two weeks, then the older ones. */
export function paletteInboxRows(
  inbox:
    | {
        recent: ReadonlyArray<{
          label: string;
          rows: ReadonlyArray<Omit<PaletteInboxRow, "groupLabel">>;
        }>;
        older: ReadonlyArray<Omit<PaletteInboxRow, "groupLabel">>;
      }
    | null
    | undefined,
): PaletteInboxRow[] {
  if (!inbox) return [];
  const pick = (row: Omit<PaletteInboxRow, "groupLabel">, groupLabel: string) => ({
    id: row.id,
    who: row.who,
    text: row.text,
    age: row.age,
    href: row.href,
    groupLabel,
  });
  return [
    ...inbox.recent.flatMap((g) => g.rows.map((row) => pick(row, g.label))),
    ...inbox.older.map((row) => pick(row, "Older")),
  ];
}

const SESSION_STATE: Record<PaletteMachine["sessions"][number]["state"], string> = {
  working: SESSION_STATUS_WORDS.working,
  waiting: SESSION_STATUS_WORDS["needs-you"],
  idle: SESSION_STATUS_WORDS.idle,
  unknown: "Open",
};

/**
 * Sessions, machines and Inbox lines as rows. A machine is named by its own
 * name ("Loki Cloud" for the cloud); a session says its state, its AI tool
 * when the session reported one, and its machine.
 */
function liveEntries(
  machines: readonly PaletteMachine[],
  inbox: readonly PaletteInboxRow[],
): PaletteEntry[] {
  const names = machineNamesFrom(machines);
  const sessions = machines.flatMap((m) =>
    m.sessions.map<PaletteEntry>((session) => ({
      kind: "session",
      key: `session:${m.channel}:${session.tab}`,
      label: session.label?.trim() || session.tab,
      sub: [
        "Session",
        SESSION_STATE[session.state],
        session.aiTool ? aiToolName(session.aiTool) : "AI tool not reported",
        machineNameFor(names, m.channel),
      ].join(" · "),
      icon: null,
      href: `/terminal?tab=${encodeURIComponent(session.tab)}`,
    })),
  );
  const machineRows = machines.map<PaletteEntry>((m) => ({
    kind: "machine",
    key: `machine:${m.channel}`,
    label: machineNameFor(names, m.channel),
    sub: `Machine · ${m.channel === "cloud" ? "server" : "computer"} · ${
      m.takesWork ? "online" : m.on ? "on, not taking work" : "offline"
    }`,
    icon: null,
    href: "/compute",
  }));
  const inboxRows = inbox.map<PaletteEntry>((row) => ({
    kind: "inbox",
    key: `inbox:${row.id}`,
    label: `${row.who} · ${row.text}`,
    sub: `Inbox · ${row.groupLabel} · ${row.age}`,
    icon: null,
    href: row.href,
  }));
  return [...sessions, ...machineRows, ...inboxRows];
}

const aiToolName = (id: string) => AI_TOOL_NAMES[id] ?? id;

/**
 * The last tie-break once something is typed: between two equally good
 * matches, a project still beats a page ("Loki" the project, "Loki" the chat).
 */
const KIND_ORDER: readonly PaletteEntry["kind"][] = [
  "project",
  "session",
  "machine",
  "inbox",
  "nav",
  "agent-prompt",
  "prompt-template",
];

/** What the palette searches: the label first, then the line under it. */
export const PALETTE_SEARCH_SPEC: SearchSpec<PaletteEntry> = {
  fields: [
    { name: "label", get: (e) => e.label },
    { name: "sub", get: (e) => e.sub },
  ],
  rank: (e) => -KIND_ORDER.indexOf(e.kind),
};

/** The rows the palette shows for the current query and composer state. */
export function filterPaletteEntries(input: {
  entries: PaletteEntry[];
  query: string;
  recent: string[];
  /** Set while a resolved command is waiting for the operator to name a project. */
  pending: boolean;
  projectNames: string[];
}): PaletteRow[] {
  const { entries, query, recent, pending, projectNames } = input;
  const q = query.trim();

  // Project-picker mode: command resolved but project ambiguous — pick one.
  if (pending) {
    return rankByQuery(projectNames, TEXT_SPEC, q)
      .map<PaletteEntry>((name) => ({
        kind: "pick-project",
        key: `pick:${name}`,
        label: name,
        sub: "Run the command here",
        icon: null,
        href: null,
        projectName: name,
      }))
      .slice(0, PALETTE_RESULT_LIMIT);
  }

  if (!q) {
    // Default ordering: recents (in order) → pages → projects → prompts.
    const byKey = new Map(entries.map((e) => [e.key, e]));
    const recentEntries = recent.map((k) => byKey.get(k)).filter(Boolean) as PaletteEntry[];
    const remaining = entries.filter((e) => !recent.includes(e.key));
    return [...recentEntries, ...remaining].slice(0, PALETTE_RESULT_LIMIT);
  }

  // One slip in a name still finds it ("lkoi" → Loki), best match first.
  const matches = searchHits(entries, PALETTE_SEARCH_SPEC, q)
    .slice(0, PALETTE_RESULT_LIMIT - 1)
    .map<PaletteRow>((hit) => ({ ...hit.item, labelMatches: hit.matches.label }));

  // The typed words can also be handed to an agent — offered last, after
  // everything they found, and worded as what it does.
  const askRow: PaletteRow = {
    kind: "run-command",
    key: "__run__",
    label: `Ask Loki to do: “${q}”`,
    sub: "Sends these words to an agent as a task",
    icon: null,
    href: null,
  };
  return [...groupedByKind(matches), askRow];
}

const GROUP_LABEL: Record<PaletteEntry["kind"], string> = {
  nav: "Pages",
  project: "Projects",
  session: "Sessions",
  machine: "Compute",
  inbox: "Inbox",
  "agent-prompt": "Prompts",
  "prompt-template": "Prompts",
  "run-command": "Ask Loki",
  "pick-project": "Projects",
};

/** What kind of thing a row is, as the heading over its group says it. */
export const paletteGroup = (row: PaletteRow): string => GROUP_LABEL[row.kind];

/** The same kind together, the kind of the best match first and best first
 *  inside each: the first row, which Enter opens, stays the best match. */
function groupedByKind(rows: PaletteRow[]): PaletteRow[] {
  const groups = new Map<string, PaletteRow[]>();
  for (const row of rows) {
    const group = groups.get(paletteGroup(row));
    if (group) group.push(row);
    else groups.set(paletteGroup(row), [row]);
  }
  return [...groups.values()].flat();
}

/**
 * The row Enter opens. Enter is a search's key, so it opens the best match;
 * it never hands the words to an agent unless that row was chosen with the
 * arrow keys first (`chosen`).
 */
export function enterTarget(rows: PaletteRow[], index: number, chosen: boolean): PaletteRow | null {
  const row = rows[index];
  if (!row) return null;
  if (row.kind === "run-command" && !chosen) return null;
  return row;
}
