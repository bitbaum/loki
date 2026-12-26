"use client";

import { Suspense, use } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { SiteFooter } from "@bitbaum/sitekit/react";
import { APP_NAME } from "@/config/brand";
import { PUBLIC_ELSEWHERE, PUBLIC_GROUPS } from "@/config/public-chrome";
import {
  NextLink,
  PUBLIC_SITE_CHROME,
  publicLinkName,
  reportData,
} from "@/components/public/PublicMasthead";
import { useListedProjects } from "@/components/public/ListedProjects";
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
          <Suspense fallback={<CatalogueLink />}>
            <Catalogue />
          </Suspense>
        </>
      }
    />
  );
}

function CatalogueLink() {
  const t = useT();
  return (
    <Link href="/fleet" className="ui-public-link-standalone text-sm">
      {t("publicChrome.catalogue")}
    </Link>
  );
}

/**
 * The public catalogue, folded: the projects /fleet lists, from /fleet's own
 * loader (loadListedProjects). It was a second list generated from the hosting
 * register until 2026-12-26, and named projects nobody had listed.
 *
 * Plain anchors to the sites, not next/link: these are other origins, and many
 * have no other inbound link for a crawler to follow. The links are in the page
 * whether or not a person opens it. A line of its own above the copyright
 * (globals.css). With nothing listed, or no answer, only the link to /fleet.
 */
function Catalogue() {
  const t = useT();
  const pending = useListedProjects();
  const projects = pending ? use(pending) : [];
  if (projects.length === 0) return <CatalogueLink />;
  return (
    <details className="ui-public-footer-fleet">
      <summary className="ui-public-footer-fleet-summary">
        {t("publicChrome.listedProjects", { count: projects.length })}
        <ChevronDown className="ui-public-footer-fleet-chevron" aria-hidden />
      </summary>
      <div className="mt-3">
        <CatalogueLink />
      </div>
      <div className="ui-public-footer-fleet-grid mt-4">
        {projects.map((project) => {
          const words = (
            <>
              <span className="ui-public-footer-fleet-name">{project.name}</span>
              {project.what && <span className="ui-public-footer-fleet-blurb">{project.what}</span>}
            </>
          );
          const className = "ui-tap flex flex-col justify-center";
          return project.site ? (
            <a
              key={project.slug}
              href={project.site}
              target="_blank"
              rel="noopener noreferrer"
              className={className}
            >
              {words}
            </a>
          ) : (
            <Link key={project.slug} href={project.page} className={className}>
              {words}
            </Link>
          );
        })}
      </div>
    </details>
  );
}
