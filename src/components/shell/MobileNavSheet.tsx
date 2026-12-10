"use client";

import Link from "next/link";
import { ExternalLink, LifeBuoy, Lock, LogOut, Settings, X } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import {
  MOBILE_NAV_ITEMS,
  SIDEBAR_SECTIONS,
  moreSheet,
  type NavItem,
  type SidebarSection,
} from "@/config/navigation";
import { ROUTES } from "@/config/auth";
import { ORANGECAT_PUBLIC_ORIGIN } from "@/config/orangecat";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { isCurrentPath } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { usePrivateZone } from "@/hooks/use-private-zone";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";
import { useOverlayLock } from "@/hooks/use-overlay-lock";
import { FeedbackNavCount } from "@/components/feedback/FeedbackNavCount";
import { useDialogFocus } from "@/hooks/use-dialog-focus";

const TAB_IDS = new Set(MOBILE_NAV_ITEMS.map((item) => item.id));

function sheetItems(section: SidebarSection): NavItem[] {
  return section.items.filter((item) => !TAB_IDS.has(item.id));
}

/** Where a row that leaves Loki goes (Bots opens OrangeCat), said before the tap; null = stays. */
function elsewhere(item: NavItem): string | null {
  if (!/^https?:\/\//.test(item.href)) return null;
  if (item.href.startsWith(ORANGECAT_PUBLIC_ORIGIN)) return "on OrangeCat";
  return `on ${new URL(item.href).hostname}`;
}

/**
 * What the lock row opens, said by name: "Unlock Memory, People, Crew and 5
 * more". It read "Unlock" alone, under "Private", with no hint of what was
 * behind it (audit, 2026-11-12).
 */
function unlockLabel(items: NavItem[]): string {
  const names = items.map((i) => i.label);
  if (names.length <= 3) return `Unlock ${names.join(", ")}`;
  return `Unlock ${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

function MobileNavRow({
  item,
  pathname,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  onNavigate: () => void;
}) {
  const isActive = isCurrentPath(pathname, item.href);
  const Icon = item.icon;
  const away = elsewhere(item);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn("ui-mobile-nav-row", isActive && "ui-mobile-nav-row-active")}
      aria-current={isActive ? "page" : undefined}
    >
      <Icon className="h-5 w-5 shrink-0 text-text-secondary" aria-hidden="true" />
      {/* The name only. Each row used to carry its one-line description,
          cut off with "…" on every phone (owner, 2026-10-21: "Talk to Loki
          with the screen off — it reads the fleet out …"). A menu of places
          is read by name; what a page is for, the page says. */}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {/* The same count the desktop sidebar shows: whether anything waits. */}
      {item.id === "feedback" && <FeedbackNavCount collapsed={false} />}
      {away && (
        <span className="flex shrink-0 items-center gap-1 text-xs text-text-tertiary">
          {away}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      )}
    </Link>
  );
}

export function MobileNavSheet({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  const { configured, unlocked } = usePrivateZone();
  const privateLocked = configured && !unlocked;
  // This is a dialog covering the app, so it owes the same two things every
  // other overlay here provides. Verified against prod before this line existed:
  // Escape left the sheet open, and the page kept scrolling behind it.
  useEscapeToClose(onClose);
  useOverlayLock(true);
  // And the keyboard: focus stayed on the page behind, and the 22nd Tab stop
  // was a row under the backdrop.
  const sheetRef = useDialogFocus();
  const { data: session } = useSession();
  // The account's rows: the sheet's own order minus the places drawn above
  // (Machines, Activity come from the sidebar's first group; the Private area
  // is the lock row of its own group).
  const accountRows = moreSheet("member", { builtOnly: true }).filter(
    (entry) => !["machines", "activity"].includes(entry.id),
  );
  const accountLabel = session?.user?.name ?? session?.user?.email ?? "Account";

  return (
    <>
      <div
        className="fixed inset-0 z-30 ui-backdrop md:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* data-fc-place="hidden": the top bar (and its feedback button) hides
          under this sheet, and the widget then drew its own floating button
          on the sheet's header, beside the close × — like <Modal> does. */}
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="ui-mobile-nav-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="More"
        data-fc-place="hidden"
      >
        <div className="ui-mobile-nav-sheet-header">
          <span className="ui-mobile-nav-sheet-title">More</span>
          <button
            type="button"
            onClick={onClose}
            className="ui-btn-icon min-h-11 min-w-11"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="ui-mobile-nav-sheet-scroll">
          {/* No "Feedback on this page" row: the feedback launcher is in the
              top bar on every page with this sheet (FeedbackLauncher), and
              the same way to the same panel, first in a menu of places, read
              as one more unexplained thing (owner, 2026-10-19). */}
          {SIDEBAR_SECTIONS.map((section) => {
            const items = sheetItems(section);
            if (items.length === 0) return null;

            if (section.private && privateLocked) {
              return (
                <div key={section.id} className="px-3 pb-2">
                  <p className="ui-mobile-nav-sheet-label">{section.label}</p>
                  <Link href="/unlock" onClick={onClose} className="ui-mobile-nav-row">
                    <Lock className="h-5 w-5 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{unlockLabel(items)}</span>
                  </Link>
                </div>
              );
            }

            return (
              <div key={section.id} className="px-3 pb-2">
                {/* The first group is the sidebar's own places the bottom bar
                    cannot fit (Machines, Activity): they lead the sheet and
                    need no heading (redesign PRD 4.2). */}
                {!section.bare && <p className="ui-mobile-nav-sheet-label">{section.label}</p>}
                <div className="space-y-1">
                  {items.map((item) => (
                    <MobileNavRow
                      key={item.id}
                      item={item}
                      pathname={pathname}
                      onNavigate={onClose}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {/* The account's own rows, in the one order both menus share
              (config/navigation moreSheet, redesign PRD 4.2): Settings, Look,
              Help and report a problem, then Sign out last and apart. This
              sheet once had no footer because the avatar menu holds the same
              rows; on a phone a person looks for them here, and two taps from
              the bottom bar is the rule (4.1). */}
          <div className="px-3 pb-2">
            <p className="ui-mobile-nav-sheet-label">{accountLabel}</p>
            <div className="space-y-1">
              {accountRows.map((entry) =>
                entry.id === "look" ? (
                  <div key={entry.id} className="ui-mobile-nav-row">
                    <span className="min-w-0 flex-1">{entry.label}</span>
                    <ThemeToggle variant="cycle" showLabel />
                  </div>
                ) : entry.id === "sign-out" ? (
                  <button
                    key={entry.id}
                    type="button"
                    className="ui-mobile-nav-row ui-mobile-nav-row-apart w-full"
                    onClick={() => signOut({ callbackUrl: ROUTES.SIGN_IN })}
                  >
                    <LogOut className="h-5 w-5 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  </button>
                ) : (
                  <Link
                    key={entry.id}
                    href={entry.href ?? "#"}
                    onClick={onClose}
                    className={cn(
                      "ui-mobile-nav-row",
                      entry.href &&
                        isCurrentPath(pathname, entry.href) &&
                        "ui-mobile-nav-row-active",
                    )}
                    aria-current={
                      entry.href && isCurrentPath(pathname, entry.href) ? "page" : undefined
                    }
                  >
                    {entry.id === "settings" ? (
                      <Settings
                        className="h-5 w-5 shrink-0 text-text-secondary"
                        aria-hidden="true"
                      />
                    ) : (
                      <LifeBuoy
                        className="h-5 w-5 shrink-0 text-text-secondary"
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  </Link>
                ),
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
