// The register as a signed-out reader may see it: the rows /fleet shows, and
// only the fields /fleet renders.
//
// WHY THIS EXISTS: /api/fleet/register used to answer anyone with the studio
// owner's WHOLE register: every project the account had, listed or not, with
// its free-text description. A description is whatever the owner typed into
// the project profile, and that is sometimes an internal brief (one named a
// private person's case). /fleet showed none of those rows, so the page
// looked fine while its "as data" link published everything behind it.
//
// The rule now: what is public is decided once, here, and both /fleet and the
// signed-out API call these functions. A row is public when its owner listed
// it (getPubliclyListedProjects, plus the client-consent gate in
// buildFleetRegister). A field is public when /fleet renders it. A description
// is not public at all yet. Listing a project is consent to show the PROJECT,
// and nothing records a separate yes for the description, so none is served.
//
// Pure: no I/O, so scripts/test/fleet-register-public.ts can pin it.
import type { HostedApp } from "./apps-conf";
import {
  buildFleetRegister,
  publicOwner,
  summarize,
  type RegisterProjectInput,
  type RegisterRow,
} from "./build";
import { projectWhat, publicProfilePath } from "./map";

/**
 * The rows /fleet lists. One function for the page and the signed-out API so
 * the two cannot disagree.
 *
 * `projects` must already be the publicly LISTED ones
 * (getPubliclyListedProjects), never an account's whole list. Unlinked hosted
 * sites (apps.conf rows with no project) are the operator's to-do list, so they
 * appear only for the owner viewing /fleet, never on the API's public answer.
 */
export function fleetPageRows(
  projects: RegisterProjectInput[],
  apps: HostedApp[],
  solonClaims: ReadonlyMap<string, string> | undefined,
  { viewerIsOwner }: { viewerIsOwner: boolean },
): RegisterRow[] {
  return buildFleetRegister(projects, apps, solonClaims, {
    includeUnlinkedSites: viewerIsOwner,
    // Always public, the owner included: /fleet is what the internet sees.
    audience: "public",
  });
}

/**
 * The rows with the reviewed public line (projectWhat) in place of the stored
 * description, which is the owner's brief and never leaves the server. The same
 * line /fleet/[slug] and the map print, so no card can disagree with its page.
 */
export function withProjectWhat(rows: RegisterRow[]): RegisterRow[] {
  return rows.map((r) => ({ ...r, description: projectWhat(r.slug) }));
}

/** One listed project as the site footer prints it. */
export type ListedProject = {
  slug: string;
  /** The title on its /fleet card. */
  name: string;
  /** Its reviewed line, or null. */
  what: string | null;
  /** Its site; null when it has none, and `page` is the link. */
  site: string | null;
  /** Its /fleet/[slug] page. */
  page: string;
};

/** The footer's list: every row it is given, by name, and only the fields named here. */
export function listedProjects(
  rows: RegisterRow[],
  titleOf: (r: RegisterRow) => string,
): ListedProject[] {
  return rows
    .map((r) => ({
      slug: r.slug,
      name: titleOf(r),
      what: projectWhat(r.slug),
      site: r.site?.url ?? null,
      page: publicProfilePath(r.slug),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** A row as /fleet renders it. Nothing else leaves the server signed out. */
export type PublicRegisterRow = {
  /** The row's anchor on /fleet (/fleet#slug) and its public profile key. */
  slug: string;
  /** The title /fleet prints. */
  name: string;
  site: {
    url: string;
    host: string;
    kind: string;
    status: string;
    /** "with X" on /fleet; null for our own work or an unconfirmed partner. */
    with: string | null;
    since: string;
  } | null;
  /** The public profile page (/fleet/<slug>), when the project is in Loki. */
  profile: string | null;
  /** On OrangeCat; `url` only when its page was seen to answer, as on /fleet. */
  orangecat: { url: string | null } | null;
  /** On Solon. /fleet prints the word, never the organisation's slug. */
  solon: boolean;
};

/** The complete public field set. The test asserts nothing outside it. */
export const PUBLIC_ROW_FIELDS = [
  "slug",
  "name",
  "site",
  "profile",
  "orangecat",
  "solon",
] as const satisfies readonly (keyof PublicRegisterRow)[];

export const PUBLIC_SITE_FIELDS = [
  "url",
  "host",
  "kind",
  "status",
  "with",
  "since",
] as const satisfies readonly (keyof NonNullable<PublicRegisterRow["site"]>)[];

/**
 * Project a register row to what /fleet renders. Built field by field, never
 * by spreading the row, so a field added to RegisterRow later stays private
 * until someone adds it here on purpose.
 */
export function publicRegisterRow(
  r: RegisterRow,
  {
    title,
    profilePath,
    orangecatUrl,
  }: {
    /** The title /fleet prints for this row. */
    title: string;
    profilePath: (slug: string) => string;
    /** The OrangeCat link /fleet renders, or null when it does not render one. */
    orangecatUrl: string | null;
  },
): PublicRegisterRow {
  return {
    slug: r.slug,
    name: title,
    site: r.site
      ? {
          url: r.site.url,
          host: r.site.host,
          kind: r.site.kind,
          status: r.site.status,
          with: publicOwner(r.site.owner),
          since: r.site.since,
        }
      : null,
    profile: r.loki ? profilePath(r.slug) : null,
    orangecat: r.orangecat ? { url: orangecatUrl } : null,
    solon: !!r.solon,
  };
}

/** The signed-out answer of /api/fleet/register. */
export function publicRegisterPayload(
  rows: PublicRegisterRow[],
  { solonChecked, generatedAt }: { solonChecked: boolean; generatedAt: string },
) {
  return {
    generatedAt,
    audience: "public" as const,
    solonChecked,
    summary: {
      projects: rows.length,
      sites: rows.filter((r) => r.site).length,
      orangecat: rows.filter((r) => r.orangecat).length,
      solon: rows.filter((r) => r.solon).length,
    },
    rows,
  };
}

/** The signed-in answer: the owner's whole register, as before. */
export function fullRegisterPayload(
  rows: RegisterRow[],
  { solonChecked, generatedAt }: { solonChecked: boolean; generatedAt: string },
) {
  return {
    generatedAt,
    audience: "operator" as const,
    // `solonChecked: false` means Solon could not be reached; its column is
    // then "unknown", not "none": a consumer must not render it as absent.
    solonChecked,
    summary: summarize(rows),
    rows,
  };
}

/**
 * May this caller read the owner's whole register?
 *
 * Yes for the studio owner (signed in, or through one of their own `ck_`
 * agent tokens, which getApiUserId resolves) and for the box's control bearer
 * (CRON_SECRET), which the scheduled jobs already carry. Anyone else, signed in
 * or not, gets the public register: another tenant's session is not the
 * owner's consent.
 */
export function mayReadFullRegister({
  callerUserId,
  ownerUserId,
  authorization,
  cronSecret,
}: {
  callerUserId: string | null;
  ownerUserId: string | null;
  authorization: string | null;
  cronSecret: string | undefined;
}): boolean {
  const secret = cronSecret?.trim();
  if (secret && authorization === `Bearer ${secret}`) return true;
  return !!callerUserId && !!ownerUserId && callerUserId === ownerUserId;
}
