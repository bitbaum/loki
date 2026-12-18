import type { ReactNode } from "react";
import { PublicMasthead } from "@/components/public/PublicMasthead";
import { PublicFooter } from "@/components/public/PublicFooter";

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
}: {
  children: ReactNode;
  /** The header's actions (PublicHeaderActions), repeated at the menu's foot. */
  right?: ReactNode;
  /** The site's places in the header. Default true; the auth and share pages
      turn them off so the marketing nav doesn't crowd what they are for. */
  showNav?: boolean;
}) {
  return (
    // Tokens (bg-background, text-*) follow next-themes on <html>. Do not pin
    // `.dark` here — that forced public/auth pages to ignore Light/Auto while
    // the signed-in app honored THEME_OPTIONS. sitekit's --sk-* are mapped to
    // the same tokens on this element (globals.css).
    <div className="ui-public-surface">
      <PublicMasthead actions={right} showNav={showNav} />

      {/* The skip link's target (sitekit draws the link from mainId). Not a
          <main>: the pages bring their own. */}
      <div id="content" tabIndex={-1} className="outline-none">
        {children}
      </div>

      <PublicFooter />
    </div>
  );
}
