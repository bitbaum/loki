/**
 * The guides: one list for the Documentation page and the Help panel
 * (redesign PRD 6.2, sheets `u-help-*`), so the two cannot name different
 * pages. Plain data; each place brings its own icons.
 */
export type DocsGuide = {
  id: "quickstart" | "desktop" | "widget" | "how" | "runs-without-you";
  title: string;
  /** The Documentation page's sentence. */
  body: string;
  /** The Help panel's few words. */
  short: string;
  href: string;
};

export const DOCS_GUIDES: readonly DocsGuide[] = [
  {
    id: "quickstart",
    title: "Quickstart",
    body: "From a new account to an idea turned into a repository and a site.",
    short: "From a new account to a site",
    href: "/docs/quickstart",
  },
  {
    id: "desktop",
    title: "Install Loki Desktop",
    body: "The desktop app that lets agents work on your own computer. Linux, Windows and Apple Silicon Macs.",
    short: "Linux, Windows, Apple Silicon",
    href: "/download",
  },
  {
    id: "widget",
    title: "Feedback widget",
    body: "Put a feedback button on any site you run — what visitors report becomes work for an agent.",
    short: "A feedback button on your site",
    href: "/docs/feedback-widget",
  },
  {
    id: "how",
    title: "How Loki works",
    body: "The whitepaper: where agents run, how work is handed over, and what needs your approval.",
    short: "Where agents run and what needs your yes",
    href: "/whitepaper",
  },
  {
    id: "runs-without-you",
    title: "What runs without you",
    body: "What a visitor can and cannot set off, and how to pause or revoke the widget.",
    short: "What a visitor can set off, and how to stop it",
    href: "/docs/feedback-widget#security",
  },
];

/**
 * "Search the docs": the guides whose title or words hold every word typed.
 * Nothing typed is every guide. There are five guides, so this is the whole
 * search; it does not look inside the pages.
 */
export function matchGuides(
  query: string,
  guides: readonly DocsGuide[] = DOCS_GUIDES,
): DocsGuide[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...guides];
  return guides.filter((g) => {
    const text = `${g.title} ${g.body} ${g.short}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
