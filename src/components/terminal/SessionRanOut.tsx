"use client";

import Link from "next/link";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { formatReset } from "@/lib/tool-state-label";

/**
 * The open session's AI tool has no usage left (R10): said in words, with when
 * it is back and the two ways on. Pressing one is the person's choice; this
 * line starts nothing.
 */
export function SessionRanOut({
  session,
  onOtherTool,
}: {
  session: SessionIndexRow | null | undefined;
  /** Opens "New session", where another tool can be chosen. */
  onOtherTool?: () => void;
}) {
  const timeZone = useSessionTimeZone();
  if (session?.waitingReason !== "limit" || session.liveness !== "live_pty") return null;
  const back = formatReset(session.limitBackAt, timeZone);
  return (
    <div className="ui-term-notice flex-wrap" role="status">
      <span className="ui-dot ui-dot-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-sm">
        {session.providerName ?? "This AI tool"} has no usage left, so this session waits.
        {back ? ` It is back ${back}.` : ""}
      </span>
      {onOtherTool && (
        <button type="button" className="ui-btn-secondary min-h-11 shrink-0" onClick={onOtherTool}>
          Use another AI tool
        </button>
      )}
      <Link href="/compute/ai" className="ui-btn-ghost min-h-11 shrink-0">
        See what is left
      </Link>
    </div>
  );
}
