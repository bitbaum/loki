import Link from "next/link";
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";
import { publishedDesktopVersion } from "@/lib/desktop-releases";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { longDate } from "@/lib/dates";

// The desktop app's release history, and only that. The product changelog is
// /changelog (CHANGELOG.md). This page used to carry a hand-kept "Platform"
// list too, under the title "Changelog"; it stopped at 2026-07-31 while still
// badged "Latest" — a second, stale copy of a record that has one home.
export const metadata = {
  title: "Loki Desktop releases",
  description: "Loki Desktop releases: what changed in each version of the desktop app, and why.",
};

/** How many of the current line's releases read in full before the rest fold. */
const CURRENT_LINE_SHOWN = 5;

type FleetRunnerRelease = (typeof FLEET_RUNNER_RELEASES)[number];

// "0.8.9" → "0.8" — releases are grouped by minor line so only the current
// line renders expanded; older lines collapse into <details>.
function minorOf(version: string): string {
  return version.split(".").slice(0, 2).join(".");
}

function ReleaseArticle({ release, isLatest }: { release: FleetRunnerRelease; isLatest: boolean }) {
  return (
    <article id={release.tag} className="ui-changelog-entry scroll-mt-24">
      <div className="ui-changelog-meta">
        <time className="ui-changelog-date" dateTime={release.date}>
          {longDate(release.date)}
        </time>
        <span className="ui-changelog-version">v{release.version}</span>
        {isLatest && <span className="ui-changelog-current">Latest</span>}
      </div>

      <h3 className="ui-changelog-entry-title">Loki Desktop {release.version}</h3>

      {release.notes && <p className="ui-changelog-notes">{release.notes}</p>}

      {release.highlights.length > 0 && (
        <ul className="ui-changelog-list">
          {release.highlights.map((line) => (
            <li key={line} className="ui-changelog-item">
              <span className="ui-changelog-bullet" aria-hidden />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}

      {release.breaking.length > 0 && (
        <div className="ui-changelog-breaking">
          <div className="ui-changelog-breaking-label">Breaking</div>
          <ul className="ui-changelog-list">
            {release.breaking.map((line) => (
              <li key={line} className="ui-changelog-item">
                <span className="ui-changelog-bullet" aria-hidden />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ui-changelog-foot">
        {/* The installers live on Loki itself now (lib/desktop-releases); the
            GitHub pages these linked to answer 404 to anyone signed out. */}
        <Link href="/download" className="ui-changelog-link">
          Download →
        </Link>
        <span className="ui-changelog-tag">{release.tag}</span>
      </div>
    </article>
  );
}

export default function ReleasesPage() {
  const published = publishedDesktopVersion();
  const latest =
    (published && FLEET_RUNNER_RELEASES.find((r) => r.version === published)) ||
    FLEET_RUNNER_RELEASES[0];
  const latestMinor = minorOf(latest.version);
  const currentLine = FLEET_RUNNER_RELEASES.filter((r) => minorOf(r.version) === latestMinor);
  // Older minor lines, in release order — each becomes one collapsed group.
  const olderLines: { minor: string; releases: FleetRunnerRelease[] }[] = [];
  for (const release of FLEET_RUNNER_RELEASES) {
    const minor = minorOf(release.version);
    if (minor === latestMinor) continue;
    const last = olderLines[olderLines.length - 1];
    if (last && last.minor === minor) last.releases.push(release);
    else olderLines.push({ minor, releases: [release] });
  }

  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <div className="ui-changelog-root">
        <div className="ui-changelog-page">
          <header>
            <div className="ui-changelog-eyebrow">Releases</div>
            <h1 className="ui-changelog-title">Loki Desktop releases</h1>
            <p className="ui-changelog-lede">
              Each version of Loki Desktop, the desktop app that runs agents on your own computer.
              The latest is{" "}
              <span className="ui-changelog-code">v{published ?? latest.version}</span>
              {published ? `, published ${longDate(latest.date)}` : ""}. What changed in Loki itself
              is on the{" "}
              <Link href="/changelog" className="ui-changelog-link">
                changelog
              </Link>
              .
            </p>
            <div className="ui-changelog-foot">
              <Link href="/download" className="ui-changelog-link">
                Download latest →
              </Link>
            </div>
            {/* Compact version index — current-line versions jump to their entry;
              archived versions jump to their collapsed minor-line group. */}
            <nav className="ui-changelog-index" aria-label="Version index">
              {FLEET_RUNNER_RELEASES.map((release) => {
                const minor = minorOf(release.version);
                const target = minor === latestMinor ? release.tag : `line-${minor}`;
                return (
                  <a key={release.tag} href={`#${target}`} className="ui-changelog-index-link">
                    v{release.version}
                  </a>
                );
              })}
            </nav>
          </header>

          <div className="ui-changelog-feed">
            <h2 className="ui-changelog-title">Every version</h2>
            {currentLine.slice(0, CURRENT_LINE_SHOWN).map((release) => (
              <ReleaseArticle
                key={release.tag}
                release={release}
                isLatest={release.version === (published ?? latest.version)}
              />
            ))}
            {/* The current line folds too, after its newest few: v0.8 alone had
                36 patch releases, all open, and made this page 21,000px on a
                phone (2026-10-01) — the same burial the older lines were
                folded to fix. */}
            {currentLine.length > CURRENT_LINE_SHOWN && (
              <details className="ui-changelog-archive scroll-mt-24">
                <summary className="ui-changelog-archive-summary">
                  {currentLine.length - CURRENT_LINE_SHOWN} earlier v
                  {minorOf(currentLine[0].version)}.x releases
                  <span className="ui-changelog-archive-range">
                    {longDate(currentLine[currentLine.length - 1].date)} –{" "}
                    {longDate(currentLine[CURRENT_LINE_SHOWN].date)}
                  </span>
                </summary>
                {currentLine.slice(CURRENT_LINE_SHOWN).map((release) => (
                  <ReleaseArticle key={release.tag} release={release} isLatest={false} />
                ))}
              </details>
            )}

            {/* Everything below the current minor line collapses — 20+ expanded
              patch entries buried the page; the archive stays one click (and
              zero JS) away, links intact for crawlers. */}
            {olderLines.map(({ minor, releases }) => (
              <details
                key={minor}
                id={`line-${minor}`}
                className="ui-changelog-archive scroll-mt-24"
              >
                <summary className="ui-changelog-archive-summary">
                  v{minor}.x — {releases.length} {releases.length === 1 ? "release" : "releases"}
                  <span className="ui-changelog-archive-range">
                    {longDate(releases[releases.length - 1].date)} – {longDate(releases[0].date)}
                  </span>
                </summary>
                {releases.map((release) => (
                  <ReleaseArticle key={release.tag} release={release} isLatest={false} />
                ))}
              </details>
            ))}
          </div>
        </div>
      </div>
    </PublicSurface>
  );
}
