"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { APP_NAME } from "@/config/brand";
import { FLEET_SITES } from "@/config/fleet-sites";
import { MISSION } from "@/config/marketing-content";
import { PUBLIC_ELSEWHERE, PUBLIC_GROUPS, type PublicLink } from "@/config/public-chrome";
import { BrandMark } from "@/components/shell/BrandMark";
import { useT } from "@/components/i18n/Messages";
import type { Translate } from "@/lib/i18n/messages";
import { openFeedback } from "@/lib/open-feedback";

const name = (t: Translate, link: PublicLink) => t.maybe(`publicNav.${link.id}`) ?? link.label;

/**
 * The public footer, on every signed-out page (redesign PRD 4.1, 6.1.1;
 * sheets v5-public-footer-desktop, v5-public-footer-v2-phone): the mark and
 * the mission, then Product, Start and Company. The header's five places are
 * not repeated here. The groups are config/public-chrome's, the same the
 * phone menu draws, so the two cannot differ.
 *
 * "Report a problem" (Company) opens the report sheet where the page has it,
 * and leads to Support where it does not: before it a signed-out person on a
 * computer had no way to report a problem.
 */
export function PublicFooter() {
  const t = useT();
  const router = useRouter();

  return (
    <footer className="ui-public-footer mx-auto max-w-6xl px-4 pb-10 sm:px-6 sm:pb-12">
      <div className="ui-public-footer-top">
        <div className="ui-public-footer-brand">
          <Link href="/" className="inline-flex min-h-11 items-center rounded-xl">
            <BrandMark />
          </Link>
          <p className="ui-public-footer-mission">{MISSION.statement}</p>
        </div>
        <div className="ui-public-footer-grid">
          {PUBLIC_GROUPS.map((group) => (
            /* No gap on a phone: the pointer:coarse floor already gives each
               link a 44px row, so an extra 8px made a 52px pitch and the
               column read as a list with holes punched in it. */
            <div key={group.id} className="flex flex-col sm:gap-2">
              <div className="ui-public-footer-heading">
                {t.maybe(`publicNavGroup.${group.id}`) ?? group.heading}
              </div>
              {group.links.map((link) =>
                link.report ? (
                  <a
                    key={link.id}
                    href={link.href}
                    className="ui-public-link-standalone text-sm"
                    onClick={(event) => {
                      event.preventDefault();
                      openFeedback(() => router.push(link.href));
                    }}
                  >
                    {name(t, link)}
                  </a>
                ) : (
                  <Link
                    key={link.id}
                    href={link.href}
                    className="ui-public-link-standalone text-sm"
                  >
                    {name(t, link)}
                  </Link>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      {/* Sites the studio builds and runs. Every one had no inbound link from
          anywhere else until this block existed (config/fleet-sites.ts).
          Plain anchors, not next/link: these are other origins, and the point
          is that a crawler follows them. Folded by default; the links are in
          the page whether or not a person opens it.

          Not "the fleet": this list is one account's sites, the studio's, and
          it says whose they are. Everyone's own catalogue is one line below. */}
      <details className="ui-public-footer-fleet">
        <summary className="ui-public-footer-fleet-summary">
          {t("publicChrome.studioSites", { count: FLEET_SITES.length })}
          {/* The same glyph the header's menu button carries: this line opens. */}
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
      <div className="ui-public-footer-bottom">
        {/* One line, no version. The terms say who Cato is: Loki is run by Cato. */}
        <div>
          {t("publicChrome.runBy", { year: String(new Date().getFullYear()), app: APP_NAME })}
        </div>
        {/* The sibling sites: other origins, in a new tab. */}
        <div className="ui-public-footer-elsewhere">
          {PUBLIC_ELSEWHERE.map((link) => (
            <a
              key={link.id}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-public-link-standalone"
            >
              {name(t, link)}
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
