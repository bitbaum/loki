"use client";

import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";

import { useState } from "react";
import { Sidebar } from "./Sidebar";
import { MobileNav } from "./MobileNav";
import { AskLokiButton } from "./AskLokiButton";
import { AppTopBar } from "./AppTopBar";
import { RefreshOnFocus } from "@/components/shared/RefreshOnFocus";
import { FleetRunnerAutoMint } from "@/components/desktop/FleetRunnerAutoMint";
import { UpdateBanner } from "@/components/desktop/UpdateBanner";
import { EmailVerificationBanner } from "@/components/shell/EmailVerificationBanner";
import { OrangeCatConnectBanner } from "@/components/shell/OrangeCatConnectBanner";
import { DemoBanner } from "@/components/shell/DemoBanner";
import { ThemeSync } from "@/components/shell/ThemeSync";
import {
  CommandPaletteProvider,
  useCommandPaletteHotkey,
  useCommandPaletteState,
} from "@/hooks/use-command-palette";
import { SIDEBAR_COLLAPSE_COOKIE, SIDEBAR_COLLAPSED_BY_DEFAULT } from "@/config/shell";
import { OwnSitePass } from "./OwnSitePass";
import { SessionExpiredPrompt } from "./SessionExpiredPrompt";
import { FeedbackWidgetProvider } from "./FeedbackWidgetContext";
import { PlanFactsProvider } from "@/components/plan/PlanFacts";
import type { PlanFacts } from "@/lib/plan-badge";
import { useRegisterDesktopOverlay } from "@/lib/desktop-overlay-bus";

// The command palette brings search, dictation and its entries. Nobody needs
// them before pressing its key, so they are not in any page's first download.
const CommandPalette = dynamic(() => import("./CommandPalette").then((m) => m.CommandPalette), {
  ssr: false,
});

export function AppShell({
  children,
  latestVersion,
  orangecatEnabled = false,
  feedbackWidget = false,
  planFacts = null,
  viewerId = null,
  ownerPass = null,
  initialSidebarCollapsed = SIDEBAR_COLLAPSED_BY_DEFAULT,
}: {
  children: React.ReactNode;
  /** The newest published Loki Desktop, for the stamp under the logo (server fact). */
  latestVersion: string;
  /** The signed-in owner's pass for Loki's own widget (server fact), else null. */
  ownerPass?: { token: string; pass: string } | null;
  /** The signed-in person's id (server fact), the floating assistant's storage scope. */
  viewerId?: string | null;
  /** Whether the OrangeCat provider is configured (server fact from the layout). */
  orangecatEnabled?: boolean;
  /** Whether Loki's own feedback widget is loaded here (server fact): the top
   *  bar then draws its launcher (FeedbackLauncher). */
  feedbackWidget?: boolean;
  /** The signed-in person's plan, read by the app layout (lib/plan-badge). */
  planFacts?: PlanFacts | null;
  /** The sidebar's width as the server read it from the cookie, so the first
   *  paint is already right and nothing slides after hydration. */
  initialSidebarCollapsed?: boolean;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed);
  // The Terminal has a sidebar of its own (every session, TerminalSidebar):
  // there the app's menu is its icon rail, so two sidebars never sit side by
  // side (G, 7 Dec 2026). Opening it there is for this visit only; the
  // remembered choice is the one for every other page.
  const onWorkspace = usePathname()?.startsWith("/terminal") ?? false;
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const paletteApi = useCommandPaletteState();
  useCommandPaletteHotkey(paletteApi);
  useRegisterDesktopOverlay(paletteApi.open);
  const [paletteSeen, setPaletteSeen] = useState(false);
  if (paletteApi.open && !paletteSeen) setPaletteSeen(true);

  const toggleSidebar = () => {
    const folded = !sidebarCollapsed;
    setSidebarCollapsed(folded);
    document.cookie = `${SIDEBAR_COLLAPSE_COOKIE}=${folded}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <CommandPaletteProvider value={paletteApi}>
      <PlanFactsProvider value={planFacts}>
        <FeedbackWidgetProvider value={feedbackWidget}>
          <ThemeSync />
          {/* First Tab stop on every signed-in page. Without it the page's first
          control was the 22nd stop, after the whole sidebar and the top bar. */}
          <a href="#content" className="ui-skip-link">
            Skip to content
          </a>
          <div className="app-shell-frame flex min-h-screen bg-surface-page text-text-primary">
            <Sidebar
              latestVersion={latestVersion}
              collapsed={onWorkspace ? !workspaceMenuOpen : sidebarCollapsed}
              onToggleCollapsed={() =>
                onWorkspace ? setWorkspaceMenuOpen((open) => !open) : toggleSidebar()
              }
            />
            <div className="app-main-column">
              <AppTopBar feedbackWidget={feedbackWidget} />
              <DemoBanner />
              <OrangeCatConnectBanner
                enabled={orangecatEnabled}
                fallback={<EmailVerificationBanner />}
              />
              <main id="content" tabIndex={-1} className="app-main">
                {children}
              </main>
            </div>
            <MobileNav />
            <AskLokiButton viewerId={viewerId} />
            {ownerPass && <OwnSitePass token={ownerPass.token} pass={ownerPass.pass} />}
            <RefreshOnFocus />
            {/* Opened by a key or a press: its code loads then, and stays. */}
            {paletteSeen && <CommandPalette />}
            <FleetRunnerAutoMint />
            {/* One prompt when a request finds the session ended. */}
            <SessionExpiredPrompt />
            <UpdateBanner />
          </div>
        </FeedbackWidgetProvider>
      </PlanFactsProvider>
    </CommandPaletteProvider>
  );
}
