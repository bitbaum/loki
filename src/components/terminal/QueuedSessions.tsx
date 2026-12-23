"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { StopButton } from "@/components/control/StopButton";
import { baseProjectKey } from "@/lib/run-tab";
import { placeInLine } from "@/lib/queue-wait";
import type { WaitingStartInfo } from "@/db/queries/queue-wait";

const POLL_MS = 5_000;

/**
 * The sessions asked for and not open yet, beside the open ones: why each
 * waits, its place in line, and Stop. They were in no list, so a start that
 * hung could only be waited for. Nothing is drawn when nothing waits.
 */
export function QueuedSessions() {
  const [starts, setStarts] = useState<WaitingStartInfo[]>([]);
  const pull = useCallback(async () => {
    try {
      const res = await fetch("/api/control/stop-waiting", { cache: "no-store" });
      if (!res.ok) return;
      setStarts(((await res.json()) as { starts?: WaitingStartInfo[] }).starts ?? []);
    } catch {
      // Offline, or a sign-in page instead of the list: the next poll asks again.
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void pull(), 0);
    const timer = setInterval(() => {
      if (!document.hidden) void pull();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [pull]);

  if (starts.length === 0) return null;
  return (
    <Section title="Not started yet">
      <List>
        {starts.map((start) => (
          <ListRow
            key={start.commandId}
            icon={Clock}
            title={start.title ?? baseProjectKey(start.tab)}
            secondary={
              // The reason is the point of the row, so it wraps instead of being cut.
              <span className="whitespace-normal">
                {[placeInLine(start.wait.position), start.wait.line].filter(Boolean).join(" · ")}
              </span>
            }
            status={start.wait.late ? "negative" : undefined}
            menu={
              <StopButton
                runId={start.runId}
                commandId={start.commandId}
                label="Stop"
                onStopped={() => void pull()}
              />
            }
          />
        ))}
      </List>
    </Section>
  );
}
