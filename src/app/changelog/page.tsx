import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { type ReactNode } from "react";
import { PublicPage } from "@/components/public/PublicPage";
import { ownRecord } from "@/lib/register/own-record";
import { loadRepoRecords, type RepoChangelogEntry } from "@/lib/register/repo-records";
import { longDate } from "@/lib/dates";
import { changeAnchor } from "@bitbaum/bip-kit";
import { recordLinks, recordText } from "@/lib/register/record-links";

/**
 * What changed in the product, dated, in the words of someone using it —
 * CHANGELOG.md in this repository, parsed by the same reader that feeds the
 * fleet map. This route used to forward to /releases, which is the Fleet
 * Runner desktop release history and still is; the product changelog and the
 * installer's release notes are two records.
 *
 * The map publishes only the newest 20 entries, as flat text. This page is the
 * whole record, so it asks the same parser (cached with the map) for every
 * entry with its sub-headings. History is not capped here: an old entry is the
 * evidence for a claim made about it.
 */
export const metadata = {
  title: "Changelog",
  description: "What changed in Loki, dated, in the words of someone using it.",
};

export const revalidate = 300;

function monthKey(date: string): string {
  return date.slice(0, 7);
}

function monthLabel(key: string): string {
  return new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Map-only fallback (no file reachable): one unheaded section of flat lines. */
function fromMap(entries: Array<{ date: string; done: string }>): RepoChangelogEntry[] {
  return entries.map((e) => ({
    date: e.date,
    title: null,
    done: e.done,
    sections: [{ heading: null, items: e.done.split("\n").map((text) => ({ lead: null, text })) }],
  }));
}

export default async function ChangelogPage() {
  const record = await ownRecord();
  const repo = record ? await loadRepoRecords(record.entry.urls.repo) : null;
  const entries: RepoChangelogEntry[] = repo?.changelog.length
    ? repo.changelog
    : fromMap(record?.entry.changelog ?? []);
  const source = repo?.source.changelog ?? record?.entry.records.source.changelog ?? null;
  // `{#id}` on a line names the roadmap step it delivered; the same model the
  // roadmap uses to link back here (bip-kit linkDevelopment).
  const links = recordLinks(record?.entry.roadmap ?? [], entries);
  const seen = new Map<string, number>();
  const anchorOf = (date: string) => {
    const n = seen.get(date) ?? 0;
    seen.set(date, n + 1);
    return changeAnchor(date, n);
  };

  const months: Array<{ key: string; entries: RepoChangelogEntry[] }> = [];
  for (const entry of entries) {
    const key = monthKey(entry.date);
    const last = months[months.length - 1];
    if (last && last.key === key) last.entries.push(entry);
    else months.push({ key, entries: [entry] });
  }

  return (
    <PublicPage
      title="Changelog"
      lede="What changed in Loki, newest first, in the words of someone using it."
      facts={
        <>
          <Link href="/releases">Loki Desktop releases</Link> · <Link href="/roadmap">Roadmap</Link>
        </>
      }
      contents={months.map((month) => ({ id: `m-${month.key}`, label: monthLabel(month.key) }))}
    >
      {!record ? (
        <p role="status">
          The development record is temporarily unavailable. Please retry shortly.
        </p>
      ) : entries.length === 0 ? (
        <p>No changes have been recorded yet.</p>
      ) : (
        months.map((month, monthIndex) => (
          <ChangelogMonth
            key={month.key}
            id={`m-${month.key}`}
            label={monthLabel(month.key)}
            count={month.entries.length}
            open={monthIndex === 0}
          >
            <ol className="ui-pp-entries">
              {month.entries.map((entry, i) => (
                <li key={`${entry.date}-${i}`} id={anchorOf(entry.date)}>
                  <time dateTime={entry.date}>{longDate(entry.date)}</time>
                  {entry.title ? <h3>{entry.title}</h3> : null}
                  {entry.sections.map((section, s) => (
                    <div key={s}>
                      {section.heading && <h4>{section.heading}</h4>}
                      <ul>
                        {section.items.map((item, j) => (
                          <li key={j}>
                            {item.lead && <strong>{recordText(item.lead)}</strong>}
                            {item.lead && item.text ? " " : null}
                            {recordText(item.text)}
                            {links.advances(`${item.lead ?? ""} ${item.text}`).map((a) => (
                              <a
                                key={a.stepAnchor ?? a.goalAnchor}
                                href={`/roadmap#${a.stepAnchor ?? a.goalAnchor}`}
                                className="ui-changelog-advance"
                              >
                                {recordText(a.goal)}
                                {a.step ? ` · ${recordText(a.step)}` : ""}
                              </a>
                            ))}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </li>
              ))}
            </ol>
          </ChangelogMonth>
        ))
      )}
      {source && (
        <p className="ui-public-meta">
          This page renders{" "}
          <a href={source} className="ui-public-link">
            CHANGELOG.md
          </a>{" "}
          from the repository.
        </p>
      )}
    </PublicPage>
  );
}

/**
 * The newest month reads in full; every older month folds behind one line that
 * says how much is in it. All 56 entries open on a phone made this page
 * 43,000px tall (2026-10-01) — the record was complete and unreadable. Nothing
 * is dropped: the list of months lands on each one, one tap opens it.
 */
function ChangelogMonth({
  id,
  label,
  count,
  open,
  children,
}: {
  id: string;
  label: string;
  count: number;
  open: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id}>
      <h2>{label}</h2>
      {open ? (
        children
      ) : (
        <details className="ui-pp-fold">
          <summary>
            {count} {count === 1 ? "entry" : "entries"}
            <ChevronDown className="ui-disclosure-chevron" aria-hidden />
          </summary>
          {children}
        </details>
      )}
    </section>
  );
}
