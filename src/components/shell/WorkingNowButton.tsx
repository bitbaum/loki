"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MonitorPlay } from "lucide-react";
import { NAV } from "@/config/navigation";
import { useStatus } from "@/hooks/use-status";
import { workNow } from "@/lib/status/work-now";

/**
 * The top bar's answer to "is anything running?": on every page, only while
 * an agent is working — a count on a screen icon that opens the session to
 * watch, by the one answer every page gives (lib/status/work-now). Nothing
 * working, nothing drawn: an empty icon would be one more thing to learn.
 */
export function WorkingNowButton() {
  const { status, stale } = useStatus();
  const pathname = usePathname() ?? "";
  // On the terminal the sessions are the page: the icon would point at itself.
  if (!status || stale || pathname.startsWith(NAV.terminal.href)) return null;
  const { working } = workNow(status);
  const count = working.length;
  if (!count) return null;
  const only = count === 1 ? working[0] : undefined;
  const label = only
    ? "1 agent working now — watch it"
    : `${count} agents working now — watch them`;
  return (
    // From a tablet up. On a phone the bar is the page's name and at most
    // three controls, as in a phone app; the Terminal tab is one thumb away.
    <Link
      href={only?.href ?? NAV.terminal.href}
      className="ui-topbar-btn ui-topbar-wide-only"
      aria-label={label}
      title={label}
    >
      <MonitorPlay className="h-5 w-5" aria-hidden="true" />
      {/* One working: a green dot. More: the count, in the same corner. */}
      {only ? (
        <span className="ui-topbar-btn-dot ui-dot-positive" aria-hidden="true" />
      ) : (
        <span className="ui-topbar-btn-count" aria-hidden="true">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </Link>
  );
}
