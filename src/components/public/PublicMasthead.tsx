"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SiteMasthead, type LinkLike, type SiteNavLinkGroup } from "@bitbaum/sitekit/react";
import { APP_NAME } from "@/config/brand";
import { MISSION } from "@/config/marketing-content";
import {
  PUBLIC_ELSEWHERE,
  PUBLIC_GROUPS,
  PUBLIC_HEADER,
  type PublicLink,
} from "@/config/public-chrome";
import { BrandMark } from "@/components/shell/BrandMark";
import { useT } from "@/components/i18n/Messages";
import type { Translate } from "@/lib/i18n/messages";

/** next/link behind sitekit's one framework seam: client-side navigation back. */
export const NextLink: LinkLike = (props) => <Link {...props} />;

/** The words sitekit's chrome prints when no brand node is given. */
export const PUBLIC_SITE_CHROME = {
  name: APP_NAME,
  tagline: MISSION.statement,
  footerNote: MISSION.statement,
};

export const publicLinkName = (t: Translate, link: PublicLink) =>
  t.maybe(`publicNav.${link.id}`) ?? link.label;

/**
 * One public link as sitekit takes it: a page of this site by `path` (so the
 * page you are on is marked), another origin by `href`.
 */
const navLink = (t: Translate, link: PublicLink): SiteNavLinkGroup["items"][number] =>
  link.external
    ? { href: link.href, label: publicLinkName(t, link) }
    : { path: link.href.replace(/^\/+/, ""), label: publicLinkName(t, link) };

/**
 * The public site's header, drawn by @bitbaum/sitekit (redesign PRD 4.1, 4.3;
 * sheets v5-public-footer-desktop, v5-public-menu-v2-phone). Loki gives it
 * only configuration, all from config/public-chrome:
 *
 *   on a computer   the header's five places as links (menuStyle "links")
 *   narrower        a full-screen sheet: those five places first and large,
 *                   the header's actions as full-width buttons, then
 *                   Product, Start, Company and the sibling sites in two
 *                   columns
 *
 * "Report a problem" is a plain link here, so it leads to Support: sitekit
 * draws links, not buttons. The report sheet is still on every page that has
 * the launcher.
 */
export function PublicMasthead({ actions, showNav }: { actions?: ReactNode; showNav: boolean }) {
  const t = useT();
  const currentPath = (usePathname() ?? "/").replace(/^\/+/, "");
  const navItems = showNav ? PUBLIC_HEADER.map((link) => navLink(t, link)) : [];
  const navGroups: SiteNavLinkGroup[] = showNav
    ? [
        // The phone sheet shows this group first, large and without a heading.
        { label: t("publicChrome.places"), items: navItems, primary: true },
        ...PUBLIC_GROUPS.map((group) => ({
          label: t.maybe(`publicNavGroup.${group.id}`) ?? group.heading,
          items: group.links.map((link) => navLink(t, link)),
        })),
        {
          label: t("publicChrome.elsewhere"),
          items: PUBLIC_ELSEWHERE.map((link) => navLink(t, link)),
        },
      ]
    : [];
  return (
    <SiteMasthead
      chrome={PUBLIC_SITE_CHROME}
      appearance="application"
      menuStyle="links"
      brand={<BrandMark responsive />}
      navItems={navItems}
      navGroups={navGroups}
      currentPath={currentPath}
      Link={NextLink}
      externalInNewTab
      actions={actions}
      mainId="content"
      skipLabel={t("publicChrome.skip")}
      navLabel={t("publicChrome.site")}
      menuLabel={t("publicChrome.menu")}
    />
  );
}
