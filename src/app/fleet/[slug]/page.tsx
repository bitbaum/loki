import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, Check } from "lucide-react";
import { loadFleetMap, publiclyListedSlugs } from "@/lib/register/load-map";
import { PublicPage } from "@/components/public/PublicPage";
import { fleetSurfaceHref } from "@/lib/fleet-context";
import { humanizeAttrKey } from "@/config/project-attrs";
import { longDate } from "@/lib/dates";
import type { FleetMapEntry, MapRoadmapItem } from "@/lib/register/map";
import { publicText } from "@/lib/register/public-copy";
import { recordText } from "@/lib/register/record-links";
import { projectTitle } from "@/lib/project-display";

/**
 * A project's public build profile — what Loki publishes about ONE project to
 * a reader with no account.
 *
 * This is the page every "via Loki" link on an OrangeCat wall should have been
 * pointing at, and the page nothing measured: the responsive gate's coverage
 * test skips any route containing "[", so the one template that renders all 36
 * projects' public profiles had never been driven through a viewport. What it
 * was serving at 390px, measured 2026-09-21: 737px of roadmap content in a
 * 390px column, clipped by the surface's own `overflow-x: hidden` so that 47%
 * of every milestone line was unreachable with no scrollbar to hint at it;
 * three of six changelog entries were internal dispatch bookkeeping, two of
 * them announcing a FAILED dispatch and stored truncated mid-word; and the
 * footer printed a raw ISO timestamp.
 *
 * The rendering rules that follow from that, in order of how much they matter:
 *
 *   - Nothing is shown that the reader cannot read. Long unbreakable tokens
 *     (URLs, hashes, paths) wrap — the fix lives on the `.ui-public-*` prose
 *     tokens in globals.css, so it holds for every public page, not this one.
 *   - Written and not-written render differently. `null` means nobody has
 *     written it yet and invites someone to; it does not print "Not recorded
 *     yet." four times as though absence were content.
 *   - What the reader came for is above what the operator came for: the
 *     product's own site and its source are in the header, not three sections
 *     down under "Technical context".
 */
export const dynamic = "force-dynamic";
export default async function PublicProjectProfile({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [map, listed] = await Promise.all([loadFleetMap(), publiclyListedSlugs()]);
  if (!map)
    return (
      <PublicPage
        back={<Link href="/fleet">All projects</Link>}
        title="This page could not be loaded"
        lede="Loki could not read the project records just now. Try again in a minute."
      >
        <p>
          <Link href="/fleet" className="ui-public-cta-ghost">
            See all projects
          </Link>
        </p>
      </PublicPage>
    );
  const found = map.projects.find((p) => p.slug === slug);
  // Consent, not ownership — and an unknown slug and an unconsented one take
  // the same exit, so this page never reveals that a private project exists.
  if (!found || !listed.has(found.slug)) notFound();
  const project = forReaders(found);

  const sections = visibleSections(project);
  const purpose = identityEntries(project);
  const site = project.urls.live;
  return (
    <PublicPage
      back={<Link href="/fleet">All projects</Link>}
      title={projectTitle(project)}
      lede={project.what ?? "Nobody has written down yet what this project is for."}
      facts={
        <>
          {statusLine(project)}
          {site ? ` · ${new URL(site).hostname}` : ""}
        </>
      }
      actions={externalLinks(project).map(({ label, url }, i) => (
        <a key={label} className={i === 0 ? "ui-public-cta" : "ui-public-cta-ghost"} href={url}>
          {label}
          <ArrowUpRight className="ml-1.5 h-4 w-4" aria-hidden />
        </a>
      ))}
      contents={sections}
    >
      {purpose.length > 0 && (
        <section id="purpose">
          <h2>What it is</h2>
          <dl className="ui-pp-terms">
            {purpose.map(([key, value]) => (
              <div key={key}>
                <dt>{humanizeAttrKey(key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {project.roadmap.length > 0 && (
        <section id="roadmap">
          <h2>Roadmap</h2>
          <ol className="ui-pp-entries">
            {project.roadmap.map((item, i) => (
              <li key={`${item.title}-${i}`}>
                <h3>{recordText(item.title)}</h3>
                <p className="ui-public-meta">{roadmapMeta(item)}</p>
                {item.milestones.length > 0 && (
                  <ul data-plain>
                    {item.milestones
                      .filter((m) => publicText(m.title))
                      .map((m) => (
                        <li className="flex gap-2.5" key={m.title}>
                          <span
                            className="ui-public-milestone-mark"
                            data-done={m.done ? "true" : "false"}
                            aria-hidden
                          >
                            {m.done ? <Check className="h-3 w-3" /> : null}
                          </span>
                          <span className="min-w-0">
                            {recordText(publicText(m.title) ?? "")}
                            <span className="sr-only">{m.done ? ": done" : ": not done"}</span>
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
                {item.source && (
                  <p>
                    <a className="ui-public-link" href={item.source}>
                      Where this comes from
                    </a>
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {project.changelog.length > 0 && (
        <section id="changelog">
          <h2>What changed</h2>
          <ol className="ui-pp-entries">
            {project.changelog.map((item, i) => (
              <li key={`${item.date}-${i}`}>
                <time dateTime={item.date}>{longDate(item.date)}</time>
                <p className="whitespace-pre-wrap">{recordText(item.done)}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section id="technical">
        <h2>How it is built</h2>
        <p>{project.stack ?? "Nobody has written down yet what it is built with."}</p>
        <p>
          <Link href={fleetSurfaceHref("chat", project.slug)} className="ui-public-link">
            Ask Loki about this project
          </Link>{" "}
          in your workspace, after signing in.
        </p>
      </section>

      <section id="unknown">
        <h2>What this page does not know</h2>
        <p>
          Anything the owner did not choose to show, and whether the site answers right now. What is
          here comes from the project&apos;s own record, read {longDate(map.generatedAt)}.
        </p>
      </section>
    </PublicPage>
  );
}

/**
 * The record with every free-text field passed through publicText, and what is
 * then empty left out. Milestones stay whole, because "9/14 steps done" counts
 * them; they are filtered where they are printed.
 */
function forReaders(project: FleetMapEntry): FleetMapEntry {
  const identity = Object.fromEntries(
    Object.entries(project.identity).map(([key, value]) => [key, publicText(value)]),
  ) as FleetMapEntry["identity"];
  return {
    ...project,
    identity,
    stack: publicText(project.stack),
    roadmap: project.roadmap.flatMap((item) => {
      const title = publicText(item.title);
      return title ? [{ ...item, title }] : [];
    }),
    changelog: project.changelog.flatMap((entry) => {
      const done = publicText(entry.done);
      return done ? [{ ...entry, done }] : [];
    }),
  };
}

type Section = { id: string; label: string };

/** The sections this project actually has, for the list beside the text. */
function visibleSections(project: FleetMapEntry): Section[] {
  const out: Section[] = [];
  if (identityEntries(project).length > 0) out.push({ id: "purpose", label: "What it is" });
  if (project.roadmap.length > 0) out.push({ id: "roadmap", label: "Roadmap" });
  if (project.changelog.length > 0) out.push({ id: "changelog", label: "What changed" });
  out.push({ id: "technical", label: "How it is built" });
  out.push({ id: "unknown", label: "What this page does not know" });
  return out;
}

/** Only the identity attributes somebody has actually written. */
function identityEntries(project: FleetMapEntry): [string, string][] {
  return Object.entries(project.identity).filter((e): e is [string, string] => !!e[1]);
}

/**
 * The register's own status, the word the project's card on /fleet prints. This
 * page used to reword "live" as "Beta: running, not released", so the two
 * pages disagreed about the same row.
 */
function statusLine(project: FleetMapEntry): string {
  return project.status === "not live" ? "Not running yet" : project.status;
}

/**
 * Progress only when it means something. A goal seeded from a spec carries
 * `progress: 0`, and "0% recorded progress" printed under every item read as a
 * measurement of the project rather than of what nobody has ticked yet.
 */
function roadmapMeta(item: MapRoadmapItem): string {
  const done = item.milestones.filter((m) => m.done).length;
  return [
    item.status ?? "status not recorded",
    item.milestones.length > 0 ? `${done}/${item.milestones.length} steps done` : null,
    item.targetDate ? `target ${longDate(item.targetDate)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The project's own addresses, labelled for a reader, in reading order. */
function externalLinks(project: FleetMapEntry): { label: string; url: string }[] {
  const { live, repo, orangecat, solon } = project.urls;
  return [
    live ? { label: "Open the product", url: live } : null,
    repo ? { label: "Source code", url: repo } : null,
    orangecat ? { label: "Back it on OrangeCat", url: orangecat } : null,
    solon ? { label: "Governance on Solon", url: solon } : null,
  ].filter((l): l is { label: string; url: string } => !!l);
}
