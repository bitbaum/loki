"use client";

import { useSyncExternalStore } from "react";
import { TopbarActionSlot, TopbarSlot } from "./TopbarSlot";
import { MessageSquare, Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCommandPalette } from "@/hooks/use-command-palette";
import { NotificationsPill } from "./NotificationsPill";
import { InboxTopCount } from "@/components/inbox/InboxNavCount";
import { WorkingNowButton } from "./WorkingNowButton";
import { FeedbackLauncher } from "./FeedbackLauncher";
import { FleetRunnerStatusPill } from "@/components/desktop/FleetRunnerStatusPill";
import { AccountMenu } from "@/components/shell/AccountMenu";
import { TopbarPlanBadge } from "@/components/plan/PlanFacts";
import { navItemForPath, pageGroupOf, UNLISTED_PAGE_TITLES } from "@/config/navigation";
import { LOKI_OPEN_EVENT } from "@/lib/client-events";
import { isProjectPagePath, isProjectWorkspacePath } from "@/lib/navigation";
import { useT } from "@/components/i18n/Messages";
import { navLabel } from "@/lib/i18n/nav";

/**
 * Slim app-shell top bar. Universal across every authenticated route.
 *
 * On a phone, left to right — the reference apps' shape (Claude, ChatGPT,
 * Grok; docs/development/design-reset-2026-10.md):
 *
 *   [back or the page's own controls] Large title ·········· search · [+] · avatar
 *
 * Every icon is a 40px circle with no border (ui-topbar-btn). The page's one
 * primary action, when it has one, renders into the slot before the avatar
 * (PageAction). From md up the sidebar names the page and this bar holds the
 * search field and the same live icons.
 *
 * Ordering rule: state before identity. Everything left of the avatar changes
 * on its own (or is the page's action); the avatar never does.
 *
 * Not here at any width: the Sessions drawer's icon. It opened a list of every
 * project's session — the Terminal page again, one click away in the rail —
 * and was the one icon in the bar whose meaning nobody could guess. The bar
 * is search · live state · bell · avatar (DD-19, DLE-13).
 */
export function AppTopBar({
  feedbackWidget = false,
}: {
  /** Loki's own feedback widget is configured here (server fact). */
  feedbackWidget?: boolean;
}) {
  const { setOpen } = useCommandPalette();
  const pathname = usePathname();
  const t = useT();
  const platformHint =
    typeof navigator !== "undefined" && /mac/i.test(navigator.platform) ? "⌘K" : "Ctrl K";

  // The page's name: the label the sidebar and the More sheet use. Pages
  // outside the nav config (sign-in, /u/<username>) get none rather than a
  // guess, and a project's own workspace names itself in its header.
  const currentNavItem = navItemForPath(pathname);
  const pageLabel = isProjectPagePath(pathname)
    ? ""
    : currentNavItem
      ? navLabel(t, currentNavItem)
      : // A page outside the navigation: its title by its address ("/unlock" is "pageTitle.unlock").
        (t.maybe(`pageTitle.${pathname.slice(1)}`) ?? UNLISTED_PAGE_TITLES[pathname] ?? "");

  // Exactly one <h1> per page, at every width (rule 1). When the page draws
  // its own h1 (PageTitle — sr-only on a phone when it says the same as this
  // bar), the name here is plain text; when the page has none, this IS the h1.
  const pageHasHeading = useMainHasHeading();
  // A page BELOW a nav entry that draws its own h1 ("Start a new project"
  // under /control) names itself. Showing the parent's label too put three
  // names on one screen: "Home" here, "Back to Inbox", and the page's title.
  const childWithOwnTitle =
    pageHasHeading &&
    !!currentNavItem &&
    pathname !== currentNavItem.href &&
    !pageGroupOf(pathname);
  const barLabel = childWithOwnTitle ? "" : pageLabel;

  return (
    <header className="ui-app-topbar">
      <TopbarSlot />
      {barLabel &&
        (pageHasHeading ? (
          <p className="ui-app-topbar-title md:hidden" aria-hidden="true">
            {barLabel}
          </p>
        ) : (
          <h1 className="ui-app-topbar-title md:sr-only">{barLabel}</h1>
        ))}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ui-app-topbar-search hidden md:flex"
        aria-label={t("shell.search")}
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <span className="ui-app-topbar-search-label">{t("shell.searchWhat")}</span>
        <kbd className="ui-palette-kbd ml-auto">{platformHint}</kbd>
      </button>
      <div className="ui-app-topbar-right">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ui-topbar-btn md:hidden"
          aria-label={t("shell.search")}
          title={t("shell.search")}
        >
          <Search className="h-5 w-5" aria-hidden="true" />
        </button>
        <FleetRunnerStatusPill />
        <WorkingNowButton />
        <FeedbackLauncher enabled={feedbackWidget} />
        {/* Loki beside the page you are on. The Loki page and the Terminal hold
            their own chat, and a project's page asks from its own header. */}
        {pathname !== "/loki" && pathname !== "/terminal" && !isProjectWorkspacePath(pathname) && (
          <button
            type="button"
            className="ui-topbar-btn ui-topbar-wide-only"
            aria-label="Ask Loki about this page"
            title="Ask Loki about this page (press ?)"
            onClick={() => window.dispatchEvent(new CustomEvent(LOKI_OPEN_EVENT, { detail: {} }))}
          >
            <MessageSquare className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
        {/* How many decisions wait: the Inbox's own count, one tap from it. */}
        <InboxTopCount />
        <NotificationsPill />
        <TopbarActionSlot />
        {/* Which plan, and one way up: from md up; on a phone it is in the account menu. */}
        <TopbarPlanBadge />
        <AccountMenu />
      </div>
    </header>
  );
}

/**
 * Does the page in <main> draw its own <h1>? Watched, because a client page
 * can mount its heading after the shell. The server answer is "yes", so a
 * page with a heading never renders two h1s, even before hydration.
 */
function useMainHasHeading(): boolean {
  return useSyncExternalStore(subscribeMain, mainHasHeading, () => true);
}

function subscribeMain(onChange: () => void): () => void {
  const main = document.querySelector(".app-main");
  if (!main) return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(main, { childList: true, subtree: true });
  return () => observer.disconnect();
}

function mainHasHeading(): boolean {
  return document.querySelector(".app-main h1") !== null;
}
