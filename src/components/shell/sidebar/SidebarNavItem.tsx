"use client";

import { useState, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import type { NavItem } from "@/config/navigation";
import { cn } from "@/lib/utils";
import { FeedbackNavCount } from "@/components/feedback/FeedbackNavCount";
import { InboxNavCount } from "@/components/inbox/InboxNavCount";
import { useT } from "@/components/i18n/Messages";
import { navDescription, navLabel } from "@/lib/i18n/nav";

export function SidebarNavItem({
  item,
  current,
  collapsed,
}: {
  item: NavItem;
  current: boolean;
  collapsed: boolean;
}) {
  const Icon = item.icon;
  const t = useT();
  const label = navLabel(t, item);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);

  // The rail shows the name under the icon; the floating name is for a
  // description only where there is no room for one.
  const handleMouseEnter = useCallback(() => {
    if (!collapsed || !linkRef.current) return;
    const rect = linkRef.current.getBoundingClientRect();
    setTooltipPos({ top: rect.top + rect.height / 2, left: rect.right + 12 });
  }, [collapsed]);

  const handleMouseLeave = useCallback(() => setTooltipPos(null), []);

  return (
    <>
      <Link
        ref={linkRef}
        href={item.href}
        title={navDescription(t, item)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        // The folded rail is icons only, and the name showed under a mouse
        // alone: a person moving with Tab saw a ring around a picture.
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        className={cn(
          "group relative ui-nav-item ui-sidebar-nav-item",
          collapsed ? "ui-sidebar-rail-item" : "",
          current && "ui-nav-item-active",
          !item.active && "opacity-40",
        )}
        aria-label={collapsed ? label : undefined}
        // MobileNav and MobileNavSheet both announce the
        // current page; the desktop sidebar styled it and stayed silent. The
        // active state existed only for people who can see it.
        aria-current={current ? "page" : undefined}
      >
        <Icon className="h-5 w-5 shrink-0" />
        {/* The folded rail names every icon under it, as the phone's bottom
            bar does: ten pictures with no words was a guessing game
            (DD-19 / DLE-13). */}
        {collapsed ? (
          <span className="ui-sidebar-rail-label" aria-hidden="true">
            {label}
          </span>
        ) : (
          <span className="min-w-0 truncate">{label}</span>
        )}
        {!collapsed && !item.active && (
          <span className="ml-auto ui-micro-label">{t("shell.soon")}</span>
        )}
        {/* Live counts stay per-item components (a query, not nav config) —
            the nav item itself remains a static definition. */}
        {item.id === "feedback" && <FeedbackNavCount collapsed={collapsed} />}
        {/* The Inbox's own count: how many decisions wait. */}
        {item.href === "/inbox" && <InboxNavCount collapsed={collapsed} />}
      </Link>
      {collapsed &&
        tooltipPos &&
        createPortal(
          <span
            className="ui-sidebar-portal-tooltip"
            style={{ top: tooltipPos.top, left: tooltipPos.left }}
          >
            {label}
          </span>,
          document.body,
        )}
    </>
  );
}
