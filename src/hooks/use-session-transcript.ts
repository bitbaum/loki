"use client";

import { useEffect, useState } from "react";
import type { TranscriptItem } from "@/lib/claude-transcript";
import type { SessionTranscriptItem } from "@/lib/session-transcript";
import type { ClaudeTranscriptState } from "./use-claude-transcript";
import { useClaudeTranscript } from "./use-claude-transcript";

function asChatItems(items: SessionTranscriptItem[]): TranscriptItem[] {
  return items.map((item, i) => ({
    id: `${item.role}-${i}-${item.at ?? ""}`,
    at: item.at,
    ...(item.role === "tool"
      ? {
          kind: "tool" as const,
          name: item.tool ?? "tool",
          summary: item.text,
          status: "done" as const,
          result: null,
        }
      : { kind: item.role, text: item.text }),
  })) as TranscriptItem[];
}

/**
 * Chat for every CLI. Claude uses the live stream. The others read
 * the CLI's own log through the session transcript API (R36).
 */
export function useSessionTranscript(
  tab: string | null,
  channel: "cloud" | "local" | undefined,
  agent: string | null | undefined,
): ClaudeTranscriptState {
  const claude = useClaudeTranscript(agent === "claude" || !agent ? tab : null, channel);
  const [other, setOther] = useState<ClaudeTranscriptState>({
    items: [],
    connected: false,
    received: false,
    sessionId: null,
  });

  useEffect(() => {
    if (!tab || !agent || agent === "claude") return;
    let closed = false;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/control/session-index/${encodeURIComponent(tab)}/transcript?last=40`,
          { cache: "no-store" },
        );
        const body = (await res.json().catch(() => null)) as {
          items?: SessionTranscriptItem[];
          sessionId?: string | null;
        } | null;
        if (closed) return;
        // Not listed yet: the runner reports a session a moment after it
        // opens. That is "opening", not a session that stopped answering.
        if (res.status === 404) {
          setOther((s) => (s.items.length > 0 ? s : { ...s, connected: true, received: false }));
          return;
        }
        setOther({
          items: asChatItems(body?.items ?? []),
          connected: res.ok,
          received: true,
          sessionId: body?.sessionId ?? null,
        });
      } catch {
        if (!closed) setOther((s) => ({ ...s, connected: false, received: true }));
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 4000);
    return () => {
      closed = true;
      window.clearInterval(id);
    };
  }, [tab, channel, agent]);

  if (agent && agent !== "claude") return other;
  return claude;
}
