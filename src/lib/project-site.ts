/**
 * A project's Site tab (redesign PRD 6.4, sheet `pages-project-site-*`): the
 * live address, the pages Loki looked at on its last walk through the site,
 * and what it found. Pure: given the stored review, it says only what the
 * review holds. A page Loki did not open is not listed as checked, and with
 * no walk yet the tab says so.
 */
import { dateWords } from "@/lib/context-packet/dated";

export type SiteReviewFacts = {
  id: string;
  status: "queued" | "running" | "paused" | "stopped" | "finished" | "failed";
  /** ISO. */
  updatedAt: string;
  coverage: ReadonlyArray<{
    url: string;
    width: number;
    result: "visited" | "blocked" | "failed";
    detail: string;
  }>;
  findings: ReadonlyArray<{
    id: string;
    title: string;
    category: "visual" | "functional" | "code";
    /** ISO when a fix was asked for; null while it waits for a decision. */
    fixRequestedAt: string | null;
  }>;
};

export type ProjectSiteView = {
  /** "loki.orangecat.ch"; null when the project has no live address. */
  address: string | null;
  url: string | null;
  /** One sentence: the state of the last walk, or that there has been none. */
  headline: string;
  /** Whether a walk is going on now. */
  walking: boolean;
  pages: Array<{ path: string; state: "checked" | "blocked" | "failed"; note: string }>;
  findings: Array<{ id: string; title: string; kind: string; state: string; waits: boolean }>;
  /** The button's words. */
  action: string;
};

const KIND: Record<SiteReviewFacts["findings"][number]["category"], string> = {
  visual: "How it looks",
  functional: "How it works",
  code: "In the code",
};

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return url;
  }
}

/** The browser's own error in a person's words. Ours pass as they are. */
export function walkTrouble(detail: string): string {
  const said = detail.replace(/\s+/g, " ").trim();
  if (!said) return "";
  if (/net::ERR|ENOTFOUND|ECONN|\bDNS\b/i.test(said)) return "the site did not answer";
  if (/Timeout \d+ ?ms exceeded/i.test(said))
    return /\b(?:click|hover|tap|fill)\b/.test(said)
      ? "something on it did not react in time"
      : "it took too long to open";
  if (/^\w+\.\w+:|Call log:|locator\(|\bat .+:\d+:\d+/.test(said))
    return "the browser stopped on it";
  return said.length > 120 ? `${said.slice(0, 119).trimEnd()}…` : said;
}

/** One line per page: a page opened at two widths is one page; the worst result is said. */
function pagesOf(coverage: SiteReviewFacts["coverage"]): ProjectSiteView["pages"] {
  const rank = { visited: 0, blocked: 1, failed: 2 } as const;
  const byPath = new Map<string, SiteReviewFacts["coverage"][number]>();
  for (const page of coverage) {
    const path = pathOf(page.url);
    const seen = byPath.get(path);
    if (!seen || rank[page.result] > rank[seen.result]) byPath.set(path, page);
  }
  return [...byPath.entries()].map(([path, page]) => {
    const why = page.result === "visited" ? "" : walkTrouble(page.detail);
    return {
      path,
      state: page.result === "visited" ? "checked" : page.result,
      note:
        page.result === "visited"
          ? "Checked"
          : page.result === "blocked"
            ? `Not opened: ${why || "blocked"}`
            : `Could not be opened${why ? `: ${why}` : ""}`,
    };
  });
}

export function projectSiteView(input: {
  liveUrl: string | null;
  review: SiteReviewFacts | null;
  /** The reader's zone, for when the last walk was. */
  timeZone: string;
}): ProjectSiteView {
  const { review, timeZone } = input;
  const address = hostOf(input.liveUrl);
  const walking = review?.status === "running" || review?.status === "queued";
  const pages = review ? pagesOf(review.coverage) : [];
  const findings = (review?.findings ?? []).map((f) => ({
    id: f.id,
    title: f.title,
    kind: KIND[f.category],
    state: f.fixRequestedAt ? "Fix asked for" : "Waits for your decision",
    waits: !f.fixRequestedAt,
  }));
  const n = findings.length;
  const found = n === 0 ? "nothing found" : `${n} ${n === 1 ? "finding" : "findings"}`;
  const headline = !review
    ? address
      ? "Loki has not walked through this site yet."
      : "This project has no live site yet. Loki can still read its code."
    : walking
      ? "Loki is walking through the site now."
      : pages.length === 0 && n === 0
        ? `The last walk, on ${dateWords(review.updatedAt, timeZone)}, could not open any page, so it says nothing about the site.`
        : review.status === "paused"
          ? `A walk is paused. ${pages.length} ${pages.length === 1 ? "page" : "pages"} so far, ${found}.`
          : review.status === "failed"
            ? `The last walk failed on ${dateWords(review.updatedAt, timeZone)}. ${pages.length === 1 ? "1 page was" : `${pages.length} pages were`} opened, ${found}.`
            : `Last walk: ${dateWords(review.updatedAt, timeZone)}. ${pages.length} ${pages.length === 1 ? "page" : "pages"} opened, ${found}.`;
  return {
    address,
    url: input.liveUrl,
    headline,
    walking,
    pages,
    findings,
    action: walking || review?.status === "paused" ? "Open the walk" : "Walk through it",
  };
}
