"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { SidebarBrand } from "./sidebar/SidebarBrand";
import { SidebarNav } from "./sidebar/SidebarNav";
import { SidebarMachines } from "./sidebar/SidebarMachines";

/**
 * The sidebar navigates. It does not act on the account.
 *
 * It used to end in a footer carrying the theme cycle, Settings, "Lock
 * private zone" and "Sign out" — plus a collapse button marked `md:hidden`
 * inside a panel marked `hidden md:flex`, so that button could never render on
 * any viewport. The account actions moved to AccountMenu in the top bar; the
 * one real collapse control has always lived in SidebarBrand, and now it is
 * the only one.
 *
 * Its foot says which machines are on, one line each (SidebarMachines): a
 * fact about where work runs, not an action on the account.
 */
export function Sidebar({
  collapsed,
  latestVersion,
  onToggleCollapsed,
}: {
  collapsed: boolean;
  /** The newest published Loki Desktop (server fact from the layout). */
  latestVersion: string;
  onToggleCollapsed: () => void;
}) {
  const pathname = usePathname();

  return (
    <aside
      className={cn("ui-sidebar hidden md:flex md:flex-col", collapsed ? "md:w-20" : "md:w-60")}
    >
      <SidebarBrand
        collapsed={collapsed}
        latestVersion={latestVersion}
        onToggleCollapsed={onToggleCollapsed}
      />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <SidebarNav pathname={pathname} collapsed={collapsed} />
      </div>
      <SidebarMachines collapsed={collapsed} />
    </aside>
  );
}
