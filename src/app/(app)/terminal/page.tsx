import type { Metadata } from "next";
import { Suspense } from "react";
import { TerminalPageClient } from "@/components/terminal/TerminalPageClient";
import { PageHead, PageTitle } from "@/components/ui/page-title";
import { isRuntimeAvailable } from "@/lib/runtime";
import { NAV } from "@/config/navigation";

export const metadata: Metadata = { title: NAV.terminal.label };

export default function TerminalPage() {
  const local = isRuntimeAvailable();
  return (
    // data-fc-place="tab": a corner button would sit over live terminal output
    // or the composer, so the feedback launcher is the slim edge tab here —
    // still on screen and one tap away, like on every other page. (It was
    // "hidden" until 2026-10, which left the desktop terminal with no way to
    // report anything but the account menu.)
    <div
      data-fc-place="tab"
      className="app-page app-page-terminal app-viewport-pane flex flex-col gap-2"
    >
      {/* The page's one title, named as the nav names it, read but not drawn:
          the session strip and the session's own header say what is on
          screen, and every row above the terminal is a row the terminal does
          not get. A visible "Terminal" over "Chat | Terminal | Browser", under
          the app's own "Chat | Terminal" strip, read as two navigations
          stacked on one page (live, 2026-12-01). It was "Live Terminal – AI
          Agent Sessions" over a sentence before that (design reset 1 and 2). */}
      <div className="sr-only">
        <PageHead title={NAV.terminal.label} onlyTitle>
          <div className="ui-page-header">
            <PageTitle title={NAV.terminal.label} />
          </div>
        </PageHead>
      </div>
      <Suspense
        fallback={<div className="ui-empty-page text-sm text-text-muted">Loading sessions…</div>}
      >
        <TerminalPageClient local={local} />
      </Suspense>
    </div>
  );
}
