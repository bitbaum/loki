import { publicOwner, type RegisterRow } from "./build";
import { hostingSaysClient, OWN_OWNERS } from "./client-work";
import { orangeCatProjectUrl } from "@/config/orangecat";
import { PUBLIC_IDENTITY_ATTRS, type PublicIdentityAttr } from "@/config/project-attrs";
import { FLEET_SITE_COPY } from "@/config/fleet-site-copy";
import { publicText, publicUrl } from "./public-copy";
import type { RepoRecords } from "./repo-records";

/**
 * The fleet MAP: the register (what exists, where it runs, where the code is)
 * plus what each project is for and what is happening on it right now.
 *
 * Why a second shape and not more columns on the register: the register is
 * the join of facts other systems own (apps.conf, the profile, OrangeCat,
 * Solon) and it is consumed as such. The map is what a reader — a person on
 * bitbaum, the assistant answering "what do we have", Cat on OrangeCat — needs
 * to orient: one line of purpose, a layer, a state, and the last thing that
 * moved. Both come from the same rows, so they cannot disagree; the map only
 * adds the activity columns Loki alone can see (runs, dev log, goals).
 *
 * Pure. All I/O happens in the route; this is unit-tested without a database.
 */

export type MapLayer =
  // "capability" until 2026-09-20. Renamed with the pillar it names: Loki is
  // the EXECUTION layer, and "capability" described what it can do rather than
  // what it is for. See orangecat/src/config/ecosystem.ts → ECOSYSTEM_PILLARS.
  "economic" | "execution" | "governance" | "client" | "product" | "demo" | "next";

export type FleetMapEntry = {
  slug: string;
  name: string;
  /** One line: what the project IS. Null when nobody has written it yet. */
  what: string | null;
  stack: string | null;
  layer: MapLayer;
  /** "live" | "demo" | "prospect" | "retired" | … from apps.conf, or "not live". */
  status: string;
  /** Who it is for: "bitbaum" = ours; anything else is a client. */
  owner: string;
  /**
   * Client work (built for a real person or organisation) and when the client
   * agreed to be shown. Null = our own. The public map carries a client entry
   * only once the client has agreed (src/lib/register/client-work.ts), so a
   * consumer that wants a portfolio section filters on this, not on owner.
   */
  client: { consentedAt: string | null } | null;
  since: string | null;
  urls: {
    live: string | null;
    repo: string | null;
    orangecat: string | null;
    solon: string | null;
  };
  /**
   * The six things a product owes a reader. These already existed in the
   * profile — attributes, `goals`, `dev_log` — and were injected into every
   * agent dispatch while being unreadable from outside the database, so a site
   * that wanted them had no choice but to type its own copy. Published here so
   * a page renders them instead of authoring them.
   */
  identity: MapIdentity;
  roadmap: MapRoadmapItem[];
  changelog: MapChangelogEntry[];
  /**
   * Where each record came from, so a reader (and the fleet page) can say
   * "written in the repository" or "not written anywhere" instead of showing
   * the same empty list for both. `repo` is ROADMAP.md / CHANGELOG.md in the
   * project's public repository, the only source there is: Loki's own goals and
   * dev log are the operator's notes (publicRoadmap).
   */
  records: {
    roadmap: "repo" | null;
    changelog: "repo" | null;
    source: { roadmap: string | null; changelog: string | null };
  };
  /** The project's own declared next step, from its dev log. Operator only: null in public. */
  next: string | null;
  now: {
    openRuns: number;
    lastRun: { outcome: string; at: string } | null;
    /** Operator only: null in public. */
    lastLog: { date: string; done: string } | null;
  };
};

export type FleetMap = {
  generatedAt: string;
  thesis: string;
  pillars: Array<{ slug: string; layer: MapLayer; role: string }>;
  summary: { projects: number; live: number; clients: number; inFlight: number };
  projects: FleetMapEntry[];
};

/** The three pillars: one thesis, three products, honest seams between them. */
export const PILLARS: ReadonlyArray<{ slug: string; layer: MapLayer; role: string }> = [
  {
    slug: "orangecat",
    layer: "economic",
    role: "Move value: identity, entities, Bitcoin settlement, the economy that remembers need.",
  },
  {
    slug: "loki",
    layer: "execution",
    role: "Get the work done: a captain over a fleet of agents, with verification and approval built in, and the people, commitments and spending the work runs on.",
  },
  {
    slug: "solon",
    layer: "governance",
    role: "Coordinate without a coercive state: signed voting, transparent treasury, rules people can recount.",
  },
];

/**
 * Not "one person plus …": the point of the three pillars is that MORE than
 * one person can build here and be treated fairly, and the studio site may
 * never call itself a one-person or solo-founder studio (bitbaum CLAUDE.md).
 * This sentence ships in the public map.json that site publishes.
 */
export const THESIS =
  "With Bitcoin, a fleet of AI agents and cryptographic governance, anyone can do what used to need the permission of a corporation, bank, platform or state.";

export type MapActivity = {
  openRuns: number;
  lastRun: { outcome: string; at: Date } | null;
};

export type MapProfile = {
  stack?: string | null;
  devLog?: Array<{ date: string; done?: string | null; next?: string | null }> | null;
  /** The four public identity attributes, already filtered to the allowlist. */
  identity?: Partial<Record<PublicIdentityAttr, string>> | null;
  /** ROADMAP.md / CHANGELOG.md from the project's repository, when it has them. */
  repo?: RepoRecords | null;
};

/**
 * What a project owes a reader. Four attributes, a roadmap and a changelog —
 * the same six everywhere, so a consumer never has to ask which surface calls
 * it what.
 *
 * Null means nobody has written it. An empty array means the project has the
 * surface and nothing on it yet. A consumer must render those differently:
 * "not written" invites someone to write it, "nothing yet" does not.
 */
export type MapIdentity = {
  problem: string | null;
  solution: string | null;
  mission: string | null;
  vision: string | null;
};

/** One step of a roadmap item, and whether it is done. */
export type MapMilestone = { title: string; done: boolean };

export type MapRoadmapItem = {
  title: string;
  /** One line written for readers, from ROADMAP.md. */
  line: string | null;
  status: string | null;
  progress: number | null;
  targetDate: string | null;
  milestones: MapMilestone[];
  /**
   * Where this item came from: the spec or brief it names, else the file. Its own field because it arrives INSIDE the milestone list
   * (`Source: https://…`) and it is not a step anyone can do.
   */
  source: string | null;
};

export type MapChangelogEntry = { date: string; done: string };

const OWN = OWN_OWNERS;

/**
 * A project's PUBLIC profile path — the only Loki URL about one project that
 * resolves for a reader with no account.
 *
 * One function because there was one hardcoded string too many. Every entry
 * Loki has ever published to an OrangeCat wall linked back to `/projects`,
 * which is the operator's private dashboard: a stranger following it lands on
 * a sign-in form, and the owner lands on all 36 projects rather than the one
 * the entry was about. The page it should have pointed at has existed the
 * whole time.
 */
export function publicProfilePath(slug: string): string {
  return `/fleet/${encodeURIComponent(slug)}`;
}

/** Client work, by the register's verdict, or the hosting row's for a row built elsewhere. */
function rowIsClient(row: RegisterRow): boolean {
  return row.client?.work ?? hostingSaysClient(row.site);
}

export function layerFor(row: RegisterRow): MapLayer {
  const pillar = PILLARS.find((p) => p.slug === row.slug);
  if (pillar) return pillar.layer;
  if (rowIsClient(row)) return "client";
  const s = row.site;
  if (!s) return "next";
  if (s.kind === "demo" || s.status === "demo") return "demo";
  if (!OWN.has(s.owner)) return "client";
  if (s.status !== "live") return "next";
  return "product";
}

function orangecatUrl(row: RegisterRow): string | null {
  return row.orangecat ? orangeCatProjectUrl(row.orangecat.projectId) : null;
}

function solonUrl(row: RegisterRow): string | null {
  return row.solon ? `https://solon.orangecat.ch/orgs/${row.solon.slug}` : null;
}

function repoUrl(row: RegisterRow): string | null {
  return row.repo ? `https://github.com/bitbaum/${row.repo}` : null;
}

/** Trimmed, or null. An attribute of whitespace is not an answer. */
function prose(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

/** The four public attributes, in reading order, never any other key. */
export function publicIdentity(profile: MapProfile | undefined): MapIdentity {
  const src = profile?.identity ?? {};
  const out = {} as MapIdentity;
  for (const key of PUBLIC_IDENTITY_ATTRS) out[key] = prose(src[key]);
  return out;
}

/** Stands in for a step publicText leaves nothing of, so "9/14 done" stays true. */
const HIDDEN_STEP = "Internal step";

/**
 * ROADMAP.md as the public roadmap. The file is written for readers, reviewed
 * in the pull request it ships in, and public because the repository is.
 *
 * Loki's `goals` rows are never a source. They are the operator's working list
 * and carry no mark that says one may be shown: on 2026-12-26 the public map
 * printed goal titles of projects nobody had listed. A project without the
 * file has no public roadmap.
 */
export function publicRoadmap(profile: MapProfile | undefined): MapRoadmapItem[] {
  const file = publicUrl(profile?.repo?.source.roadmap);
  return (profile?.repo?.roadmap ?? []).flatMap((g) => {
    const title = publicText(g.title);
    if (!title) return [];
    const steps = (g.milestones ?? []).filter((m) => prose(m?.title));
    return [
      {
        title,
        line: publicText(g.line),
        status: publicText(g.status),
        progress: typeof g.progress === "number" ? g.progress : null,
        targetDate: g.targetDate ? g.targetDate.slice(0, 10) : null,
        milestones: steps
          .filter((m) => !sourcePointer(m.title))
          .map((m) => ({ title: publicText(m.title) ?? HIDDEN_STEP, done: m.done === true })),
        source: publicUrl(steps.map((m) => sourcePointer(m.title)).find((u) => u)) ?? file,
      },
    ];
  });
}

/** Whether the project's repository holds a roadmap and a changelog, and where. */
export function recordSources(profile: MapProfile | undefined): FleetMapEntry["records"] {
  const repo = profile?.repo ?? null;
  return {
    roadmap: repo?.roadmap.length ? "repo" : null,
    changelog: repo?.changelog.length ? "repo" : null,
    source: { roadmap: repo?.source.roadmap ?? null, changelog: repo?.source.changelog ?? null },
  };
}

/**
 * The `Source: https://…` entry that goal seeding leaves in a milestone list.
 *
 * It is provenance, not a step — nobody can tick it — and rendering it as one
 * put an unbreakable 90-character URL in the middle of public prose. Measured
 * at 390px on /fleet/heidi: 737px of content in a 390px column, clipped by an
 * ancestor's `overflow-x: hidden`, so 47% of every milestone line was
 * unreachable and there was no scrollbar to say so. Lifted out here and shown
 * as a link, the roadmap is steps again and the provenance is still published.
 */
function sourcePointer(title: string): string | null {
  const m = /^source:\s*(https?:\/\/\S+)$/i.exec(title.trim());
  return m ? m[1] : null;
}

/**
 * CHANGELOG.md as the public changelog, newest first and capped: a changelog is
 * a front page, not an export.
 *
 * The dev log is never a source. It is what runs and operators write for the
 * next session, and it named server paths, ports and secrets' names on the
 * public map until 2026-12-26.
 */
export function publicChangelog(profile: MapProfile | undefined, limit = 20): MapChangelogEntry[] {
  return (profile?.repo?.changelog ?? [])
    .flatMap((e) => {
      const done = publicText(e.done);
      return done ? [{ date: e.date.slice(0, 10), done }] : [];
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, limit);
}

/**
 * What a project is, as every public surface prints it under the name: the
 * reviewed line in FLEET_SITE_COPY, and nothing else. Null when there is none.
 *
 * No fallback, on purpose. The stored description is whatever the owner typed
 * to brief an agent, and falling back to it published one that named a private
 * person's case (2026-12-26). A README opening is written for whoever opens the
 * repository. A line becomes public by being added to that file in a pull request.
 */
export function projectWhat(slug: string): string | null {
  return FLEET_SITE_COPY[slug]?.blurb ?? null;
}

/**
 * The operator's map: every project it is given, with briefs and log lines.
 * Never served as it is. The public one is publicFleetMap (public-map.ts).
 */
export function buildFleetMap(
  rows: RegisterRow[],
  profiles: ReadonlyMap<string, MapProfile>,
  activity: ReadonlyMap<string, MapActivity>,
  now: Date = new Date(),
): FleetMap {
  const projects: FleetMapEntry[] = rows.map((row) => {
    const profile = profiles.get(row.slug);
    const act = activity.get(row.slug);
    const log = [...(profile?.devLog ?? [])].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    // Dev-log dates arrive as timestamps; the map speaks in days.
    const logDate = log?.date ? log.date.slice(0, 10) : null;
    return {
      slug: row.slug,
      name: row.name,
      what: profile?.repo?.lead ?? row.description,
      stack: profile?.stack?.trim() || null,
      layer: layerFor(row),
      // A project with no hosting row but a live URL IS live (loki and orangecat
      // are served from the main Caddyfile, not apps.conf); liveUrl is the SSOT
      // for "is it served", the register row only adds kind/owner/since.
      status: row.site?.status ?? (row.loki?.liveUrl ? "live" : "not live"),
      owner: row.site?.owner ?? "bitbaum",
      client: rowIsClient(row) ? { consentedAt: row.client?.consentedAt ?? null } : null,
      since: row.site?.since && row.site.since !== "-" ? row.site.since : null,
      urls: {
        live: row.site?.url ?? row.loki?.liveUrl ?? null,
        repo: repoUrl(row),
        orangecat: orangecatUrl(row),
        solon: solonUrl(row),
      },
      identity: publicIdentity(profile),
      roadmap: publicRoadmap(profile),
      changelog: publicChangelog(profile),
      records: recordSources(profile),
      next: log?.next?.trim() || null,
      now: {
        openRuns: act?.openRuns ?? 0,
        lastRun: act?.lastRun
          ? { outcome: act.lastRun.outcome, at: act.lastRun.at.toISOString() }
          : null,
        lastLog: log?.done && logDate ? { date: logDate, done: log.done.trim() } : null,
      },
    };
  });

  // Pillars first, then live products, then clients, demos, the rest — a map
  // reads top-down, so the shape of the studio is the first thing seen.
  const rank: Record<MapLayer, number> = {
    economic: 0,
    execution: 0,
    governance: 0,
    product: 1,
    client: 2,
    demo: 3,
    next: 4,
  };
  projects.sort((a, b) => rank[a.layer] - rank[b.layer] || a.slug.localeCompare(b.slug));

  return {
    generatedAt: now.toISOString(),
    thesis: THESIS,
    pillars: [...PILLARS],
    summary: {
      projects: projects.length,
      live: projects.filter((p) => p.status === "live").length,
      clients: projects.filter((p) => p.layer === "client").length,
      inFlight: projects.reduce((n, p) => n + p.now.openRuns, 0),
    },
    projects,
  };
}

/**
 * One line per project — the overview the assistant retrieves for "what do we
 * have?". Facts only, in a fixed order, so the same map always embeds the same.
 *
 * With `max` (a prompt's budget) every project still gets its line, and the
 * lines get shorter. Cutting the finished text instead dropped whole projects:
 * on 2026-12-26 the last fifteen of 34, Tlonix, Skif and BiasLens among them,
 * so Loki's own chat did not know they exist.
 */
export function renderFleetMapOverview(map: FleetMap, max = Infinity): string {
  const head = [
    `Fleet map (${map.summary.projects} projects, ${map.summary.live} live, ${map.summary.clients} client systems). ${map.thesis}`,
    ...map.pillars.map((p) => `Pillar ${p.slug} (${p.layer} layer): ${p.role}`),
  ].join("\n");
  const room = Math.floor((max - head.length) / Math.max(1, map.projects.length)) - 1;
  const lines = map.projects.map((p) => {
    const always = [
      `${p.layer}, ${p.status}${publicOwner(p.owner) ? `, for ${publicOwner(p.owner)}` : ""}`,
      p.urls.live ? `live at ${p.urls.live}` : null,
    ]
      .filter(Boolean)
      .join("; ");
    const what = shorten(
      p.what ?? "(no description yet)",
      room - p.slug.length - always.length - " — ; ".length,
    );
    let line = `${p.slug} — ${what}; ${always}`;
    for (const more of [
      p.urls.repo ? `code ${p.urls.repo}` : null,
      p.now.lastLog ? `last log ${p.now.lastLog.date}: ${p.now.lastLog.done}` : null,
      p.next ? `next: ${p.next}` : null,
    ]) {
      if (more && line.length + more.length + 2 <= room) line += `; ${more}`;
    }
    return line;
  });
  return [head, ...lines].join("\n");
}

/** At a word's end; never to nothing, so a line always says something. */
function shorten(text: string, most: number): string {
  if (text.length <= most) return text;
  const cut = text.slice(0, Math.max(24, most - 1));
  return `${cut.slice(0, cut.lastIndexOf(" ") > 12 ? cut.lastIndexOf(" ") : undefined)}…`;
}
