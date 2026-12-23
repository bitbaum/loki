import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { FinalCta } from "@/components/public/FinalCta";
import { ROADMAP } from "@/config/marketing-content";
import { ownRecord } from "@/lib/register/own-record";
import { loadRepoRecords } from "@/lib/register/repo-records";
import { recordLinks } from "@/lib/register/record-links";
import { buildJourney } from "@/lib/register/roadmap-journey";
import { RoadmapJourney } from "@/components/public/RoadmapJourney";
import { longDate } from "@/lib/dates";

export const metadata = {
  title: "Roadmap",
  description: ROADMAP.lede,
};

// The record changes when ROADMAP.md merges; a five-minute page cache matches
// the map's own.
export const revalidate = 300;

export default async function RoadmapPage() {
  const record = await ownRecord();
  const source = record?.entry.records.source.roadmap ?? null;
  // The whole changelog (the map carries only the newest entries), so a step
  // shipped months ago still links to the day it shipped.
  const repo = record ? await loadRepoRecords(record.entry.urls.repo) : null;
  const links = record
    ? recordLinks(
        record.entry.roadmap,
        repo?.changelog.length ? repo.changelog : record.entry.changelog,
      )
    : undefined;
  return (
    <PublicPage title={ROADMAP.title} lede={ROADMAP.lede} after={<FinalCta />}>
      <div data-wide>
        {!record ? (
          <p role="status">
            The development record is temporarily unavailable. Please retry shortly.
          </p>
        ) : record.entry.roadmap.length === 0 ? (
          <p>No roadmap items have been recorded yet.</p>
        ) : (
          // Drawn as a road — behind us, you are here, ahead — instead of four
          // stacked lists of equal weight (see RoadmapJourney).
          <RoadmapJourney journey={buildJourney(record.entry.roadmap)} links={links} />
        )}
      </div>

      <section id="constant" data-stack>
        <h2>{ROADMAP.throughlines.title}</h2>
        <ol className="ui-pp-points" data-wide>
          {ROADMAP.throughlines.items.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </li>
          ))}
        </ol>
        <p className="ui-public-meta">
          {ROADMAP.closer}
          {source && (
            <>
              {" "}
              This page renders{" "}
              <a href={source} className="ui-public-link">
                ROADMAP.md
              </a>{" "}
              from the repository, read {longDate(new Date().toISOString().slice(0, 10))}.
            </>
          )}
        </p>
        <p className="flex gap-6">
          <Link href="/changelog" className="ui-public-text-link">
            Changelog
          </Link>
          <Link href="/thoughts" className="ui-public-text-link">
            Thoughts
          </Link>
        </p>
      </section>
    </PublicPage>
  );
}
