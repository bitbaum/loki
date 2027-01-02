import type { ReactNode } from "react";
import type { SessionStatus } from "@/lib/session-status";
import { CONNECTION_WORDS, type TerminalLiveState } from "./TerminalMobileHeader";
import { SESSION_STATUS_DOT } from "./session-status-dot";

/** The session's one header row: its name and state, then its switches. */
export function WideSessionHeader({
  title,
  where,
  state,
  status = null,
  statusWords = null,
  bar,
}: {
  title: string;
  /** AI tool, computer, folder and branch: what a message here reaches. */
  where: string;
  state: TerminalLiveState;
  /** What the session is doing (lib/session-status), shown once connected. */
  status?: SessionStatus | null;
  statusWords?: string | null;
  bar: ReactNode;
}) {
  const words = CONNECTION_WORDS[state] || (state === "live" ? statusWords : null);
  return (
    <>
      <div className="ui-term-shell-name">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium text-text-primary">{title}</h2>
          {where && <p className="ui-term-where">{where}</p>}
        </div>
        {words && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-text-tertiary">
            <span
              className={
                state === "live" && status
                  ? SESSION_STATUS_DOT[status]
                  : "ui-term-live-dot ui-term-live-dot-pending"
              }
              aria-hidden="true"
            />
            {words}
          </span>
        )}
      </div>
      <div className="ui-term-shell-switches">{bar}</div>
    </>
  );
}
