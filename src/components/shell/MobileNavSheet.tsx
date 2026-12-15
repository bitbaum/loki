"use client";

import Link from "next/link";
import {
  Activity,
  BarChart3,
  ExternalLink,
  LifeBuoy,
  Lock,
  LogOut,
  Moon,
  Server,
  Bot,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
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
import { useStatus } from "@/hooks/use-status";
import { machineMenuLine, machinesNeedingCare } from "@/lib/status/model";
import { useT } from "@/components/i18n/Messages";
import { menuLabel, navLabel, navSectionLabel } from "@/lib/i18n/nav";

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
  const t = useT();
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
      <span className="ui-mobile-nav-row-name">{navLabel(t, item)}</span>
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

const MENU_ICON: Record<string, LucideIcon> = {
  compute: Server,
  robots: Bot,
  activity: Activity,
  business: BarChart3,
  private: Lock,
  settings: Settings,
  look: Moon,
  help: LifeBuoy,
};

export function MobileNavSheet({
  pathname,
  onClose,
  onHelp,
}: {
  pathname: string;
  onClose: () => void;
  /**
   * Opens Help (the guides, and reporting a problem), as the account menu
   * does on a computer. On a phone this row went to the Support page.
   */
  onHelp?: () => void;
}) {
  const t = useT();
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
  const { status } = useStatus();
  const viewer = status?.viewer ?? "member";
  // One menu, one order (config/navigation moreSheet, redesign PRD 4.2):
  // Compute, Activity, Business (owner, once it exists), Private area,
  // Settings, Look, Help and report a problem, then Sign out last and apart.
  // A member who set a PIN before the rule keeps the row that opens it.
  const rows = moreSheet(viewer === "owner" || configured ? "owner" : "member", {
    builtOnly: true,
  }).filter((entry) => entry.id !== "sign-out" && (entry.id !== "business" || viewer === "owner"));
  const accountLabel = session?.user?.name ?? session?.user?.email ?? "Account";
  const needCare = machinesNeedingCare(status);
  const privateSection = SIDEBAR_SECTIONS.find((section) => section.private);
  // Pages that still have their own address until the place that takes them
  // over is built (Inbox, Projects, Activity): reachable, below the menu.
  const otherSections = SIDEBAR_SECTIONS.filter((section) => !section.bare && !section.private);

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
        aria-label={t("shell.more")}
        data-fc-place="hidden"
      >
        {/* Who is signed in, first: a person knows whose menu they opened
            before they act (PRD 4.2, reason 1). */}
        <div className="ui-mobile-nav-sheet-header">
          <span className="min-w-0">
            <span className="ui-mobile-nav-sheet-title block truncate">{accountLabel}</span>
            <span className="block text-xs text-text-tertiary">
              {t("shell.signedInOnThisPhone", {
                role: viewer === "owner" ? t("shell.owner") : t("shell.member"),
              })}
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ui-btn-icon min-h-11 min-w-11"
            aria-label={t("shell.closeNavigation")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="ui-mobile-nav-sheet-scroll">
          <div className="space-y-1 px-3 pb-2">
            {rows.map((entry) => {
              const Icon = MENU_ICON[entry.id] ?? Settings;
              const icon = (
                <Icon className="h-5 w-5 shrink-0 text-text-secondary" aria-hidden="true" />
              );
              if (entry.id === "look") {
                return (
                  <div key={entry.id} className="ui-mobile-nav-row">
                    {icon}
                    <span className="ui-mobile-nav-row-name">{menuLabel(t, entry)}</span>
                    <ThemeToggle variant="cycle" showLabel />
                  </div>
                );
              }
              if (entry.id === "help" && onHelp) {
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="ui-mobile-nav-row w-full"
                    onClick={() => {
                      onClose();
                      onHelp();
                    }}
                  >
                    {icon}
                    <span className="ui-mobile-nav-row-name">{menuLabel(t, entry)}</span>
                  </button>
                );
              }
              const href = entry.href ?? "#";
              const current = isCurrentPath(pathname, href);
              const row = (
                <Link
                  href={href}
                  onClick={onClose}
                  className={cn("ui-mobile-nav-row", current && "ui-mobile-nav-row-active")}
                  aria-current={current ? "page" : undefined}
                >
                  {icon}
                  <span className="ui-mobile-nav-row-name">{menuLabel(t, entry)}</span>
                  {entry.id === "compute" && needCare > 0 && (
                    <span className="ui-mobile-nav-note">
                      {t("shell.needCare", { count: needCare })}
                    </span>
                  )}
                  {entry.id === "private" && (
                    <span className="ui-mobile-nav-note">
                      {privateLocked
                        ? t("shell.privateLocked")
                        : configured
                          ? t("shell.privateOpen")
                          : t("shell.privateSetPin")}
                    </span>
                  )}
                  {entry.id === "business" && (
                    <span className="ui-mobile-nav-note">{t("shell.ownerOnly")}</span>
                  )}
                </Link>
              );
              if (entry.id === "compute") {
                return (
                  <div key={entry.id}>
                    {row}
                    {/* The same lines as the sidebar's foot on a computer:
                        each machine by its own name, from the one status model. */}
                    {(status?.machines.length ?? 0) > 0 && (
                      <ul className="ui-mobile-nav-machines">
                        {status!.machines.map((m) => (
                          <li key={m.channel}>
                            <span
                              className={cn("ui-dot", m.on ? "ui-dot-positive" : "ui-dot-neutral")}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 truncate">
                              {m.name ?? t("shell.computerWithNoName")} · {machineMenuLine(m)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              }
              if (entry.id === "private" && privateSection && configured && unlocked) {
                // Open: the places behind the PIN, under the row that names them.
                return (
                  <div key={entry.id}>
                    {row}
                    <div className="space-y-1 pl-8">
                      {sheetItems(privateSection).map((item) => (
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
              }
              return <div key={entry.id}>{row}</div>;
            })}
          </div>

          {otherSections.map((section) => {
            const items = sheetItems(section);
            if (items.length === 0) return null;
            return (
              <div key={section.id} className="px-3 pb-2">
                <p className="ui-mobile-nav-sheet-label">{navSectionLabel(t, section)}</p>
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

          <div className="px-3 pb-2">
            <button
              type="button"
              className="ui-mobile-nav-row ui-mobile-nav-row-apart w-full"
              onClick={() => signOut({ callbackUrl: ROUTES.SIGN_IN })}
            >
              <LogOut className="h-5 w-5 shrink-0 text-text-secondary" aria-hidden="true" />
              <span className="ui-mobile-nav-row-name">{t("shell.signOut")}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
