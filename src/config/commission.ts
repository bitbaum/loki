/** Bitbaum owns engagement terms. Loki consumes the published view. */
export const COMMISSION = {
  path: "/change",
  submitPath: "/api/commission",
  buildPath: "/api/projects/from-website",
  studioOrigin: "https://bitbaum.orangecat.ch",
  studioContractUrl: "https://bitbaum.orangecat.ch/commission.json",
  studioHireUrl: "https://bitbaum.orangecat.ch/hire/",
  draftKey: "loki:website-brief:v1",
  maxWebsite: 500,
  maxChanges: 1200,
} as const;

/**
 * What a person can do with a website address on /change. SSOT for the label,
 * the button, the reassurance line and the repo-name suffix of each mode.
 *
 * - refresh: a new version OF that site, for its owner — brand and content kept.
 *   The address alone starts a free consultation (config/site-consult) before
 *   anything is built; its findings become fixes the owner keeps or drops.
 * - inspired: a new, independent site that only borrows ideas from it — layout,
 *   structure, interaction, mood. Its name, logo, words, pictures and code stay
 *   theirs; the result is the asker's own and must not pass for the original.
 */
export const WEBSITE_MODES = {
  refresh: {
    label: "Improve this site",
    title: "See what your site is costing you.",
    intro:
      "Name your website. Before anything is built, Loki reads it the way a new visitor and Google do and tells you, in plain words, what is losing you visitors and enquiries — and what is already right. You keep the fixes you want, add anything else in your own words, and Loki's agents build the new version. Your live site is not touched until you have reviewed it.",
    changesLabel: "What should change",
    action: "Build a new version",
    note: "Loki builds it as a private preview link first — your live site is not touched, and nothing is set up until you say yes.",
    nameSuffix: "refresh",
    placeholder:
      "Your website, e.g. “my-bakery.ch” — Loki looks at it first and tells you what it finds.",
  },
  inspired: {
    label: "Make my own, inspired by it",
    title: "A site of your own, from one you like.",
    intro:
      "Name a website whose feel you like and say what yours is for. Loki's agents build a new site that borrows its ideas — never its name, words or pictures — and you review it before anything goes live.",
    changesLabel: "What yours is for",
    action: "Build my own site",
    note: "Ideas only — their name, logo, words and pictures are not copied.",
    nameSuffix: "inspired",
    placeholder:
      "e.g. “I love how stripe.com feels — make me something like it for my pottery studio.”",
  },
  new: {
    label: "Start from scratch",
    // A newcomer has no website to name (Agata, 4 Dec 2026): the page must not
    // greet her with "what your site is costing you" (walk, 7 Dec 2026).
    title: "Your first website.",
    intro:
      "Say what your business is and what the site should do. Loki's studio builds it as a private preview link you can open on your phone, and nothing is published until you say yes.",
    changesLabel: "What your site is for",
    action: "Build my site",
    note: "Loki builds it as a private preview link first. Nothing is published, and nothing is set up until you say yes.",
    nameSuffix: "",
    placeholder:
      "e.g. “A site for my beauty salon in Zürich: treatments, prices, opening hours, and a way to book.”",
  },
} as const;

export type WebsiteMode = keyof typeof WEBSITE_MODES;
export const WEBSITE_MODE_IDS = Object.keys(WEBSITE_MODES) as [WebsiteMode, ...WebsiteMode[]];
