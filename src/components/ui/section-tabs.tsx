"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { pageGroupOf } from "@/config/navigation";
import { cn } from "@/lib/utils";

/**
 * The row under the title that goes between the pages of one place (the Inbox
 * and its Approvals, Reports, …). Drawn by PageShell from the one navigation
 * config, so a page added to a place shows here without being told to. A page
 * that belongs to no place draws nothing.
 */
export function SectionTabs() {
  const pathname = usePathname();
  const current = useRef<HTMLAnchorElement>(null);
  const group = pageGroupOf(pathname);
  // A phone shows the first few; the current one is brought into view.
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);
  if (!group) return null;
  return (
    <nav aria-label={group.label} className="ui-project-tabs">
      {group.tabs.map((tab) => {
        const active = tab.href === pathname;
        return (
          <Link
            key={tab.href}
            ref={active ? current : undefined}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn("ui-project-tab", active && "ui-project-tab-active")}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
