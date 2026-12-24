import type { ReactNode } from "react";
import { PublicMasthead } from "@/components/public/PublicMasthead";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicReportLinks } from "@/components/public/PublicReportLinks";

export type NavLink = { label: string; href: string };

/**
 * Every public page: the header, the page, the footer. The header and the
 * footer are @bitbaum/sitekit's (PublicMasthead, PublicFooter); this file
 * only puts them around the page.
 */
export function PublicSurface({
  children,
  right,
  showNav = true,
  showMenu = true,
}: {
  children: ReactNode;
  /** The header's actions (PublicHeaderActions), repeated at the menu's foot. */
  right?: ReactNode;
  /** The site's places in the header on a computer. Default true; the auth
      and share pages turn them off so the marketing nav doesn't crowd what
      they are for. */
  showNav?: boolean;
  /** The phone menu. Default true; share pages keep it (Sign in lives there
      on a phone), the auth pages turn it off. */
  showMenu?: boolean;
}) {
  return (
    // Tokens (bg-background, text-*) follow next-themes on <html>. Do not pin
    // `.dark` here — that forced public/auth pages to ignore Light/Auto while
    // the signed-in app honored THEME_OPTIONS. sitekit's --sk-* are mapped to
    // the same tokens on this element (globals.css).
    <div className="ui-public-surface">
      <PublicMasthead actions={right} showNav={showNav} showMenu={showMenu} />
      <PublicReportLinks />

      {/* The skip link's target (sitekit draws the link from mainId). Not a
          <main>: the pages bring their own. */}
      <div id="content" tabIndex={-1} className="outline-none">
        {children}
      </div>

      {/* The page offers "Report a problem" itself (footer and phone menu), so
          the feedback widget draws nothing of its own: its "Watching" pill sat
          over the words of every public page. */}
      <div data-fc-place="host">
        <PublicFooter />
      </div>
    </div>
  );
}
