"use client";

import { SIDEBAR_PLACES, pageGroupOf } from "@/config/navigation";
import { isCurrentPath } from "@/lib/navigation";
import { useT } from "@/components/i18n/Messages";
import { SidebarNavItem } from "./SidebarNavItem";

/**
 * The sidebar's places, in one list with nothing folded (PRD section 4, R134
 * item 3). It held 17 links in five folded groups, several of them the same
 * things seen twice; those pages are tabs of the place they belong to now
 * (PAGE_GROUPS), and the Private area is in the avatar menu.
 */
export function SidebarNav({ pathname, collapsed }: { pathname: string; collapsed: boolean }) {
  const t = useT();
  // On a tab whose address is not below its place's (Robots, on Compute) the
  // place is still the current one.
  const place = pageGroupOf(pathname)?.title;
  return (
    <nav
      aria-label={t("shell.primary")}
      className={collapsed ? "space-y-0.5 px-2 py-4" : "space-y-0.5 px-3 py-4"}
    >
      {SIDEBAR_PLACES.map((item) => (
        <SidebarNavItem
          key={item.id}
          item={item}
          current={place ? item.label === place : isCurrentPath(pathname, item.href)}
          collapsed={collapsed}
        />
      ))}
    </nav>
  );
}
