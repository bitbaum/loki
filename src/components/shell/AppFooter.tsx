"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { NAV } from "@/config/navigation";
import { LOKI_OPEN_EVENT } from "@/lib/client-events";
import { isProjectWorkspacePath } from "@/lib/navigation";

/**
 * Micro footer, desktop only (mobile uses MobileNav): where to get help, and
 * Loki beside the page you are on. Asking Loki was a round button floating
 * over the bottom right corner, where it covered the last row's own button on
 * every list. A copy that is not the live one says so; "prod" said nothing to
 * anybody, so the live one says nothing.
 */
export function AppFooter() {
  const pathname = usePathname();
  return (
    <footer className="ui-app-footer">
      {process.env.NODE_ENV !== "production" && (
        <span className="ui-app-footer-cell">
          <span className="ui-app-footer-dot" aria-hidden="true" />
          Local copy
        </span>
      )}
      <span className="ml-auto flex items-center gap-5">
        <Link href="/support" className="ui-app-footer-cell">
          Help
        </Link>
        <Link href={NAV.system.href} className="ui-app-footer-cell">
          Health
        </Link>
        {!isProjectWorkspacePath(pathname) && (
          <button
            type="button"
            className="ui-app-footer-cell"
            title="Ask Loki about this page (press ?)"
            onClick={() => window.dispatchEvent(new CustomEvent(LOKI_OPEN_EVENT, { detail: {} }))}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Ask Loki here
          </button>
        )}
      </span>
    </footer>
  );
}
