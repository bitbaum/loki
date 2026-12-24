"use client";

import { useEffect, useState } from "react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { MarkdownText } from "@/components/ui/markdown-text";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { formatViewerDateTime } from "@/lib/dates";
import { machineNameFor } from "@/lib/machine-name";
import type { SessionIndexRow } from "@/lib/session-index-load";
import type { SessionTranscriptItem } from "@/lib/session-transcript";
import { sessionLine } from "./session-names";

const AGAIN_MS = 16_000;
type Read = { items?: SessionTranscriptItem[]; asOf?: string; error?: string };

/**
 * The conversation of a session started outside Loki (R29), read from its AI
 * tool's own log on that machine. Read again while it is open; nothing is
 * typed into it.
 */
export function OutsideSession({
  session,
  onClose,
}: {
  session: SessionIndexRow;
  onClose: () => void;
}) {
  const names = useMachineNames();
  const timeZone = useSessionTimeZone();
  const [read, setRead] = useState<Read | null>(null);
  const { id } = session;

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const look = async () => {
      const next = await fetch(
        `/api/control/session-index/${encodeURIComponent(id)}/transcript?last=60`,
      )
        .then((res) => res.json() as Promise<Read>)
        .catch((): Read => ({ error: "Loki could not be reached. Trying again." }));
      if (stopped) return;
      // What was read stays on screen while a later read fails.
      setRead((had) => (next.items || !had?.items ? next : { ...had, error: next.error }));
      timer = window.setTimeout(() => void look(), AGAIN_MS);
    };
    void look();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [id]);

  const items = read?.items?.filter((i) => i.role !== "tool" && i.text.trim()) ?? [];
  return (
    <DetailSheet
      title={sessionLine(session, timeZone)}
      subtitle={[
        session.providerName,
        machineNameFor(names, session.machine),
        read?.asOf && `read ${formatViewerDateTime(read.asOf, timeZone)}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      size="lg"
      onClose={onClose}
    >
      {!read && <p className="text-sm text-text-secondary">Reading it from that machine.</p>}
      {read?.error && (
        <p role="status" className="text-sm text-text-secondary">
          {read.error}
        </p>
      )}
      {read?.items && items.length === 0 && (
        <p className="text-sm text-text-secondary">Nothing was said in it yet.</p>
      )}
      <ol className="flex flex-col gap-4">
        {items.map((item, i) => (
          <li key={`${item.at ?? ""}:${i}`}>
            <p className="text-xs text-text-tertiary">
              {item.role === "user" ? "You" : (session.providerName ?? "The agent")}
            </p>
            {item.role === "user" ? (
              <p className="whitespace-pre-wrap break-words text-sm">{item.text}</p>
            ) : (
              <MarkdownText text={item.text} className="text-sm" />
            )}
          </li>
        ))}
      </ol>
    </DetailSheet>
  );
}
