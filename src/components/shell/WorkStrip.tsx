"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { NAV } from "@/config/navigation";
import { useStatus } from "@/hooks/use-status";
import { workNow } from "@/lib/status/work-now";
import { LokiMark } from "./LokiMark";

/**
 * What is being built, held just above the phone's tab bar, the way a music
 * app keeps its player there: the project, the AI tool and the machine, one
 * tap from watching it. Only while something runs, and never on the Terminal,
 * where the session itself is the page. It lives inside the tab bar, so it
 * steps aside whenever the bar does.
 */
export function WorkStrip() {
  const { status, stale } = useStatus();
  const pathname = usePathname() ?? "";
  if (!status || stale || pathname.startsWith(NAV.terminal.href)) return null;
  const { working } = workNow(status);
  const first = working[0];
  if (!first) return null;
  const where = [first.aiTool, first.machine].filter(Boolean).join(" · ");
  return (
    <Link href={working.length === 1 ? first.href : NAV.terminal.href} className="ui-work-strip">
      <LokiMark turns="tiny" className="ui-topbar-spiral-watching h-6 w-6 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="ui-work-strip-name">
          {first.project}
          {working.length > 1 && ` and ${working.length - 1} more`}
        </span>
        <span className="ui-work-strip-where">{where || "Working now"}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
    </Link>
  );
}
