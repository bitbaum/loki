import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";
import { publishedDesktopVersion } from "@/lib/desktop-releases";
import { PublicPage } from "@/components/public/PublicPage";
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

function ReleaseEntry({ release, isLatest }: { release: FleetRunnerRelease; isLatest: boolean }) {
  return (
    <li id={`v${release.version}`}>
      <time dateTime={release.date}>{longDate(release.date)}</time>
      <h3>
        Loki Desktop {release.version}
        {isLatest && <span className="ui-pp-tag">Latest</span>}
      </h3>
      {release.notes && <p>{release.notes}</p>}
      {release.highlights.length > 0 && (
        <ul>
          {release.highlights.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {release.breaking.length > 0 && (
        <div>
          <h4>Needs something from you</h4>
          <ul>
            {release.breaking.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </li>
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

  const earlier = currentLine.slice(CURRENT_LINE_SHOWN);

  return (
    <PublicPage
      title="Loki Desktop releases"
      lede="Each version of Loki Desktop, the app that runs agents on your own computer."
      facts={
        <>
          Latest: {published ?? latest.version}
          {published ? `, ${longDate(latest.date)}` : ""} ·{" "}
          <Link href="/changelog">What changed in Loki itself</Link>
        </>
      }
      actions={
        <Link href="/download" className="ui-public-cta">
          Download
        </Link>
      }
      contents={[
        { id: `line-${latestMinor}`, label: `Version ${latestMinor}` },
        ...olderLines.map(({ minor }) => ({ id: `line-${minor}`, label: `Version ${minor}` })),
      ]}
    >
      <section id={`line-${latestMinor}`}>
        <h2>Version {latestMinor}</h2>
        <ol className="ui-pp-entries">
          {currentLine.slice(0, CURRENT_LINE_SHOWN).map((release) => (
            <ReleaseEntry
              key={release.version}
              release={release}
              isLatest={release.version === (published ?? latest.version)}
            />
          ))}
        </ol>
        {/* The current line folds too, after its newest few: v0.8 alone had
            36 patch releases, all open, and made this page 21,000px on a
            phone (2026-10-01) — the same burial the older lines were folded
            to fix. */}
        {earlier.length > 0 && (
          <Fold
            label={`${earlier.length} earlier`}
            range={`${longDate(earlier[earlier.length - 1].date)} – ${longDate(earlier[0].date)}`}
            releases={earlier}
          />
        )}
      </section>
      {olderLines.map(({ minor, releases }) => (
        <section key={minor} id={`line-${minor}`}>
          <h2>Version {minor}</h2>
          <Fold
            label={`${releases.length} ${releases.length === 1 ? "release" : "releases"}`}
            range={`${longDate(releases[releases.length - 1].date)} – ${longDate(releases[0].date)}`}
            releases={releases}
          />
        </section>
      ))}
    </PublicPage>
  );
}

/** Older versions behind one line: a tap away, and still in the page. */
function Fold({
  label,
  range,
  releases,
}: {
  label: string;
  range: string;
  releases: FleetRunnerRelease[];
}) {
  return (
    <details className="ui-pp-fold">
      <summary>
        {label}
        <span className="ui-pp-fold-note">{range}</span>
        <ChevronDown className="ui-disclosure-chevron" aria-hidden />
      </summary>
      <ol className="ui-pp-entries">
        {releases.map((release) => (
          <ReleaseEntry key={release.version} release={release} isLatest={false} />
        ))}
      </ol>
    </details>
  );
}
