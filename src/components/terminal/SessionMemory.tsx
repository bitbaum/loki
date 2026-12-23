"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { memoryGauge, type SessionMemory } from "@/lib/session-memory";
import { typeCommand } from "@/lib/session-keystrokes";

const FREE_WORDS =
  "This session is near its memory limit. Commit what you have now, end the heavy commands you no longer need, then go on.";

/** How much of its memory a session uses now (R39). Nothing when its machine
 *  does not measure it: an empty bar would read as "none used". */
export function MemoryGaugeBar({
  memory,
  className,
}: {
  memory: SessionMemory | null | undefined;
  className?: string;
}) {
  const gauge = memoryGauge(memory);
  if (!gauge) return null;
  const percent = Math.round(gauge.share * 100);
  return (
    <span
      className={cn("ui-session-memory", className)}
      title={gauge.note ?? "Memory this session uses now, of what it may use"}
    >
      <span className="ui-session-memory-words">Memory {gauge.words}</span>
      <span
        className="ui-mrow-bar"
        role="meter"
        aria-label="Memory used by this session"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span
          className={cn("ui-mrow-bar-fill", gauge.tone !== "ok" && "ui-mrow-bar-warn")}
          style={{ inlineSize: `${Math.max(2, percent)}%` }}
        />
      </span>
    </span>
  );
}

/** Near the limit it is said above the session, with what can be done. */
export function SessionMemoryNotice({
  memory,
  live,
  sendKey,
}: {
  memory: SessionMemory | null | undefined;
  live: boolean;
  sendKey: (key: string) => Promise<void>;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gauge = memoryGauge(memory);
  if (!gauge?.note) return null;
  const ask = () => {
    setBusy(true);
    typeCommand(sendKey, FREE_WORDS)
      .then(
        () => setSaid("Asked it to save its work and free memory."),
        (e: unknown) => setSaid(e instanceof Error ? e.message : "It was not sent."),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div
      className="ui-card-shell flex flex-wrap items-center gap-3 p-3"
      data-testid="memory-notice"
    >
      <MemoryGaugeBar memory={memory} />
      <p className="min-w-0 flex-1 text-sm text-text-secondary">{gauge.note}</p>
      <button
        type="button"
        className="ui-btn-secondary min-h-11"
        disabled={busy || !live}
        onClick={ask}
      >
        Free memory
      </button>
      {said && (
        <p className="w-full text-sm text-text-secondary" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
