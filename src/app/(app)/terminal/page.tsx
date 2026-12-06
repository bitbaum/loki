import type { Metadata } from "next";
import { Suspense } from "react";
import { TerminalPageClient } from "@/components/terminal/TerminalPageClient";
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
      className="app-page ui-term-page app-viewport-pane flex flex-col gap-2"
    >
      {/* The page's title is the nav's and the top bar's; it is not drawn a
          second time above the terminal. It was a heading, then a five-row
          provider card, then two bars: the terminal was left with six lines
          (owner, 2026-12-05). Who is signed in is one chip in the toolbar. */}
      <h1 className="sr-only">{NAV.terminal.label}</h1>
      <Suspense
        fallback={<div className="ui-empty-page text-sm text-text-muted">Loading sessions…</div>}
      >
        <TerminalPageClient local={local} />
      </Suspense>
    </div>
  );
}
