"use client";

import { CancelRunButton } from "@/components/activity/CancelRunButton";
import { CancelStartButton } from "./CancelStartButton";
import type { SessionIndexRow } from "@/lib/session-index-load";

/**
 * What an ended session offers: Resume, or, while it is being brought back,
 * Cancel. Resume used to come back at once while the first one still waited
 * for a place, and pressing it again started the work twice (R134-15).
 */
export function EarlierAction({
  session: s,
  busy,
  action,
  name,
  className,
  onResume,
  onChanged,
}: {
  session: Pick<SessionIndexRow, "resuming">;
  busy: boolean;
  action: string;
  name: string;
  className: string;
  onResume: () => void;
  onChanged: () => void;
}) {
  if (s.resuming)
    return s.resuming.runId ? (
      <CancelRunButton
        runId={s.resuming.runId}
        what={`resuming ${name}`}
        running={false}
        className={className}
        onCancelled={onChanged}
      />
    ) : s.resuming.commandId ? (
      <CancelStartButton
        commandId={s.resuming.commandId}
        what={`starting ${name}`}
        className={className}
        onCancelled={onChanged}
      />
    ) : null;
  return (
    <button type="button" className={className} disabled={busy} onClick={onResume}>
      {busy ? "Resuming…" : action}
    </button>
  );
}
