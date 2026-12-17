/**
 * The public site's places, once (redesign PRD 4.1 "Public site", 4.3 points
 * 5 and 8; sheets v5-public-footer-desktop, v5-public-menu-v2-phone).
 *
 * The header, the footer and the phone menu each kept a list of their own,
 * and they had drifted: the phone menu left out No screen, Whitepaper,
 * Releases, License and Terms, which the desktop footer had. All three now
 * read this file, so a place cannot be on a computer and missing on a phone.
 *
 *   header   five places, on a computer in the bar and on a phone as the
 *            menu's first rows
 *   groups   Product, Start, Company: the footer's columns and the phone
 *            menu's groups, the same links in the same order
 *   elsewhere  the sibling sites, one quiet line in both
 *
 * A deliberate boundary lives here: every entry applies to the whole
 * platform, not to one user. A person's own pages (their Thoughts, their
 * profile) are in the app and on /u/<name>, never in the public chrome.
 *
 * The words are in the message catalogue under `publicNav.<id>`; the English
 * here is read from it.
 */
import en from "@/messages/en.json";
import { BUILD_PAGE } from "@/config/build-paths";
import { FUND_PAGE } from "@/config/fund-path";
import { COMMISSION } from "@/config/commission";
import { ECOSYSTEM } from "@/config/ecosystem";
import { NO_SCREEN_PUBLIC_PATH } from "@/config/no-screen";

type PublicLinkId = keyof typeof en.publicNav;
export type PublicLink = {
  id: PublicLinkId;
  label: string;
  href: string;
  /** Another origin: opens in a new tab. */
  external?: boolean;
  /** Opens the report sheet where the page has it; the link itself leads to Support. */
  report?: boolean;
};
export type PublicGroup = {
  id: keyof typeof en.publicNavGroup;
  heading: string;
  links: PublicLink[];
};

const link = (id: PublicLinkId, href: string, extra: Partial<PublicLink> = {}): PublicLink => ({
  id,
  label: en.publicNav[id],
  href,
  ...extra,
});

export const PUBLIC_HEADER: readonly PublicLink[] = [
  link("why", "/why"),
  link("pricing", "/pricing"),
  link("thoughts", "/thoughts"),
  link("docs", "/docs"),
  link("download", "/download"),
];

export const PUBLIC_GROUPS: readonly PublicGroup[] = [
  {
    id: "product",
    heading: en.publicNavGroup.product,
    links: [
      link("how-it-works", "/how-it-works"),
      link("compare", "/compare"),
      link("no-screen", NO_SCREEN_PUBLIC_PATH),
      link("roadmap", "/roadmap"),
      link("whitepaper", "/whitepaper"),
      link("fleet", "/fleet"),
      link("changelog", "/changelog"),
      link("releases", "/releases"),
    ],
  },
  {
    id: "start",
    heading: en.publicNavGroup.start,
    links: [
      link("build", BUILD_PAGE.path),
      link("fund", FUND_PAGE.path),
      link("change", COMMISSION.path),
      link("take", "/take"),
    ],
  },
  {
    id: "company",
    heading: en.publicNavGroup.company,
    links: [
      link("investors", "/investors"),
      link("support", "/support"),
      link("report", "/support", { report: true }),
      link("license", "/license"),
      link("privacy", "/privacy"),
      link("terms", "/terms"),
    ],
  },
];

/** The sibling sites. Other origins: the reader is told they are leaving. */
export const PUBLIC_ELSEWHERE: readonly PublicLink[] = [
  link("orangecat", ECOSYSTEM.orangeCat.siteUrl, { external: true }),
  link("solon", ECOSYSTEM.solon.siteUrl, { external: true }),
  link("bitbaum", "https://bitbaum.orangecat.ch/hire/", { external: true }),
];

/** Every link the public chrome offers, in the order it is read. */
export function publicChromeLinks(): PublicLink[] {
  return [...PUBLIC_HEADER, ...PUBLIC_GROUPS.flatMap((g) => g.links), ...PUBLIC_ELSEWHERE];
}

/** Every page of this site the public chrome links, once each. */
export function publicChromePaths(): string[] {
  return [
    ...new Set(
      publicChromeLinks()
        .filter((l) => !l.external)
        .map((l) => l.href),
    ),
  ];
}
