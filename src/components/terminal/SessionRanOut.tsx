"use client";

import { useState } from "react";
import Link from "next/link";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { formatReset } from "@/lib/tool-state-label";
import { CarryOnSheet } from "./CarryOnSheet";

/**
 * The open session's AI tool has no usage left (R10): said in words, with when
 * it is back and a one-tap context-preserving handoff to another AI tool
 * (Claude → Codex → Antigravity) or another computer/server.
 */
export function SessionRanOut({
  session,
  onOtherTool,
  onCarriedOn,
}: {
  session: SessionIndexRow | null | undefined;
  /** Fallback to "New session" when carry-on is unavailable. */
  onOtherTool?: () => void;
  /** Called with the new tab and machine once CarryOnSheet hands off work. */
  onCarriedOn?: (tab: string, machine: "cloud" | "local") => void;
}) {
  const timeZone = useSessionTimeZone();
  const [carryOpen, setCarryOpen] = useState(false);
  if (session?.waitingReason !== "limit" || session.liveness !== "live_pty") return null;
  const back = formatReset(session.limitBackAt, timeZone);
  return (
    <>
      <div className="ui-term-notice flex-wrap" role="status">
        <span className="ui-dot ui-dot-warning" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm">
          {session.providerName ?? "This AI tool"} has no usage left, so this session waits.
          {back ? ` It is back ${back}.` : ""}
        </span>
        <button
          type="button"
          className="ui-btn-primary min-h-11 shrink-0"
          onClick={() => (session.tab ? setCarryOpen(true) : onOtherTool?.())}
        >
          Switch AI tool &amp; keep context
        </button>
        <Link href="/compute/ai" className="ui-btn-ghost min-h-11 shrink-0">
          See what is left
        </Link>
      </div>
      {carryOpen && session.tab && (
        <CarryOnSheet
          tab={session.tab}
          name={session.title ?? session.tab}
          onClose={() => setCarryOpen(false)}
          onStarted={(nextTab, nextMachine) => {
            setCarryOpen(false);
            if (nextTab && nextMachine) onCarriedOn?.(nextTab, nextMachine);
          }}
        />
      )}
    </>
  );
}
