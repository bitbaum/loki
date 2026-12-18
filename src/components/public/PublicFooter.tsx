"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { SiteFooter } from "@bitbaum/sitekit/react";
import { APP_NAME } from "@/config/brand";
import { FLEET_SITES } from "@/config/fleet-sites";
import { PUBLIC_ELSEWHERE, PUBLIC_GROUPS } from "@/config/public-chrome";
import {
  NextLink,
  PUBLIC_SITE_CHROME,
  publicLinkName,
  reportData,
} from "@/components/public/PublicMasthead";
import { BrandMark } from "@/components/shell/BrandMark";
import { useT } from "@/components/i18n/Messages";

/**
 * The public footer, on every signed-out page (redesign PRD 4.1, 6.1.1;
 * sheets v5-public-footer-desktop, v5-public-footer-v2-phone), drawn by
 * @bitbaum/sitekit: the mark and the mission, then Product, Start and
 * Company. The header's five places are not repeated here. The groups are
 * config/public-chrome's, the same the phone menu draws, so the two cannot
 * differ.
 *
 * "Report a problem" (Company) leads to Support, and opens the report sheet
 * where the page has it (PublicReportLinks): before it a signed-out person on
 * a computer had no way to report a problem.
 */
export function PublicFooter() {
  const t = useT();
  const currentPath = usePathname() ?? "/";
  return (
    <SiteFooter
      chrome={PUBLIC_SITE_CHROME}
      appearance="application"
      Link={NextLink}
      currentPath={currentPath}
      externalInNewTab
      brand={<BrandMark />}
      // One line, no version. The terms say who Cato is: Loki is run by Cato.
      copyright={t("publicChrome.runBy", {
        year: String(new Date().getFullYear()),
        app: APP_NAME,
      })}
      label={t("publicChrome.footer")}
      groups={PUBLIC_GROUPS.map((group) => ({
        label: t.maybe(`publicNavGroup.${group.id}`) ?? group.heading,
        links: group.links.map((link) => ({
          href: link.href,
          label: publicLinkName(t, link),
          data: reportData(link),
        })),
      }))}
      extra={
        <>
          {/* The sibling sites: other origins, in a new tab. */}
          <span className="ui-public-footer-elsewhere">
            {PUBLIC_ELSEWHERE.map((link) => (
              <a
                key={link.id}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-public-link-standalone"
              >
                {publicLinkName(t, link)}
              </a>
            ))}
          </span>
          {/* Sites the studio builds and runs. Every one had no inbound link
              from anywhere else until this block existed (config/fleet-sites).
              Plain anchors, not next/link: these are other origins, and the
              point is that a crawler follows them. Folded by default; the
              links are in the page whether or not a person opens it. A line
              of its own above the copyright (globals.css).

              Not "the fleet": this list is one account's sites, the studio's,
              and it says whose they are. Everyone's own catalogue is one line
              below. */}
          <details className="ui-public-footer-fleet">
            <summary className="ui-public-footer-fleet-summary">
              {t("publicChrome.studioSites", { count: FLEET_SITES.length })}
              <ChevronDown className="ui-public-footer-fleet-chevron" aria-hidden />
            </summary>
            <div className="mt-3">
              <Link href="/fleet" className="ui-public-link-standalone text-sm">
                {t("publicChrome.catalogue")}
              </Link>
            </div>
            <div className="ui-public-footer-fleet-grid mt-4">
              {FLEET_SITES.map((site) => (
                <a
                  key={site.url}
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-tap flex flex-col justify-center"
                >
                  <span className="ui-public-footer-fleet-name">{site.name}</span>
                  <span className="ui-public-footer-fleet-blurb">{site.blurb}</span>
                </a>
              ))}
            </div>
          </details>
        </>
      }
    />
  );
}
