import { projectWhat, type FleetMap, type FleetMapEntry } from "./map";
import { publicText, publicUrl } from "./public-copy";

/**
 * The fleet map as anyone may read it: /api/fleet/map, /fleet/[slug], the
 * public chat.
 *
 * An allowlist. Every field is named here, at every level, and nothing is
 * spread, so a column added to the operator's map stays private until someone
 * writes it below. Free text goes through publicText as well. `next` and
 * `now.lastLog` are the operator's notes; the keys stay, always null, because
 * other sites read this shape.
 *
 * It decides fields, not projects: loadFleetMap hands it only listed ones.
 */
export function publicFleetMap(map: FleetMap): FleetMap {
  return {
    generatedAt: map.generatedAt,
    thesis: map.thesis,
    pillars: map.pillars.map((p) => ({ slug: p.slug, layer: p.layer, role: p.role })),
    summary: {
      projects: map.summary.projects,
      live: map.summary.live,
      clients: map.summary.clients,
      inFlight: map.summary.inFlight,
    },
    projects: map.projects.map(publicEntry),
  };
}

function publicEntry(p: FleetMapEntry): FleetMapEntry {
  return {
    slug: p.slug,
    name: publicText(p.name) ?? p.slug,
    what: projectWhat(p.slug),
    stack: publicText(p.stack),
    layer: p.layer,
    status: p.status,
    owner: p.owner,
    client: p.client ? { consentedAt: p.client.consentedAt } : null,
    since: p.since,
    urls: {
      live: publicUrl(p.urls.live),
      repo: publicUrl(p.urls.repo),
      orangecat: publicUrl(p.urls.orangecat),
      solon: publicUrl(p.urls.solon),
    },
    identity: {
      problem: publicText(p.identity.problem),
      solution: publicText(p.identity.solution),
      mission: publicText(p.identity.mission),
      vision: publicText(p.identity.vision),
    },
    // Built from the repository's public files only, and gated there.
    roadmap: p.roadmap.map((r) => ({
      title: r.title,
      line: r.line,
      status: r.status,
      progress: r.progress,
      targetDate: r.targetDate,
      milestones: r.milestones.map((m) => ({ title: m.title, done: m.done })),
      source: r.source,
    })),
    changelog: p.changelog.map((c) => ({ date: c.date, done: c.done })),
    records: {
      roadmap: p.records.roadmap,
      changelog: p.records.changelog,
      source: {
        roadmap: publicUrl(p.records.source.roadmap),
        changelog: publicUrl(p.records.source.changelog),
      },
    },
    next: null,
    now: {
      openRuns: p.now.openRuns,
      lastRun: p.now.lastRun ? { outcome: p.now.lastRun.outcome, at: p.now.lastRun.at } : null,
      lastLog: null,
    },
  };
}
