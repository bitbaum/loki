"use client";

import Link from "next/link";
import {
  Activity,
  BarChart3,
  LifeBuoy,
  Lock,
  LogOut,
  Moon,
  Server,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { PRIVATE_NAV_ITEMS, moreSheet, type NavItem } from "@/config/navigation";
import { ROUTES } from "@/config/auth";
import { SheetGrip } from "@/components/ui/sheet-grip";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { isCurrentPath } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { usePrivateZone } from "@/hooks/use-private-zone";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";
import { useOverlayLock } from "@/hooks/use-overlay-lock";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { useStatus } from "@/hooks/use-status";
import { machineMenuLine, machinesNeedingCare } from "@/lib/status/model";
import { useT } from "@/components/i18n/Messages";
import { menuLabel, navLabel } from "@/lib/i18n/nav";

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
    </Link>
  );
}

const MENU_ICON: Record<string, LucideIcon> = {
  compute: Server,
  activity: Activity,
  business: BarChart3,
  private: Lock,
  settings: Settings,
  look: Moon,
  help: LifeBuoy,
};

/** Rows that answer the same question share a ground: where work runs, the
 *  owner's own places, then the app itself. */
const ROW_GROUP: Record<string, number> = { compute: 0, activity: 0, business: 1, private: 1 };

function groupRows<T extends { id: string }>(rows: readonly T[]): T[][] {
  return [0, 1, 2]
    .map((group) => rows.filter((row) => (ROW_GROUP[row.id] ?? 2) === group))
    .filter((group) => group.length > 0);
}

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
        <SheetGrip onClose={onClose} />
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
          {groupRows(rows).map((group) => (
            <div key={group[0]!.id} className="ui-mobile-nav-group">
              {group.map((entry) => {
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
                                className={cn(
                                  "ui-dot",
                                  m.on ? "ui-dot-positive" : "ui-dot-neutral",
                                )}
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
                if (entry.id === "private" && configured && unlocked) {
                  // Open: the places behind the PIN, under the row that names them.
                  return (
                    <div key={entry.id}>
                      {row}
                      <div className="ps-8">
                        {PRIVATE_NAV_ITEMS.map((item) => (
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
          ))}

          {/* Last and apart, so it is not tapped by accident. */}
          <div className="ui-mobile-nav-group">
            <button
              type="button"
              className="ui-mobile-nav-row w-full"
              onClick={() => {
                void import("@/lib/end-remote-sessions").then(({ endRemoteSessionsThen }) =>
                  endRemoteSessionsThen(() => signOut({ callbackUrl: ROUTES.SIGN_IN })),
                );
              }}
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
