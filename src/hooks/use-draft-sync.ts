"use client";

import { useEffect, useRef } from "react";
import { putJson } from "@/lib/api/fetch";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { DRAFT_MAX, draftStep, type KeptDraft } from "@/lib/desk/rules";
import { deskSession, deskWindowId, useDesk } from "./use-desk";

const KEEP_AFTER_MS = 500;
const key = (session: string) => `loki:draft-synced:${session}`;

/** Per window: two windows of one browser hold their own words. Storage only
 *  carries it over a reload. */
const syncedHere = new Map<string, KeptDraft>();

function readSynced(session: string): KeptDraft | null {
  const here = syncedHere.get(session);
  if (here) return here;
  try {
    const had = JSON.parse(window.localStorage.getItem(key(session)) ?? "null") as unknown;
    if (!had || typeof had !== "object") return null;
    const { text, rev } = had as Partial<KeptDraft>;
    return typeof text === "string" && typeof rev === "number" ? { text, rev } : null;
  } catch {
    return null;
  }
}

function writeSynced(session: string, synced: KeptDraft) {
  syncedHere.set(session, synced);
  try {
    window.localStorage.setItem(key(session), JSON.stringify(synced));
  } catch {
    // Without storage the next visit reads the kept words again.
  }
}

/**
 * The words typed for a session and not sent yet, on every device the person
 * has it open on (R25). `show` puts words in the box. A message that goes out
 * empties the box, and with it the box on the other devices.
 */
export function useDraftSync(
  channel: BuilderChannel,
  tab: string,
  text: string,
  show: (text: string) => void,
  enabled = true,
): void {
  const session = deskSession(channel, tab);
  const { draft } = useDesk();
  const kept = draft?.session === session ? draft.kept : undefined;
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  }, [show]);

  useEffect(() => {
    // Nothing was heard about this session yet.
    if (!enabled || kept === undefined) return;
    // This window wrote it and the answer has not come back yet: those words
    // are known here, so a box emptied by Send never fills up again.
    if (kept && kept.by === deskWindowId() && kept.rev > (readSynced(session)?.rev ?? 0))
      writeSynced(session, { text: kept.text, rev: kept.rev });
    const step = draftStep(text, readSynced(session), kept);
    if (step.do === "show") {
      if (kept) writeSynced(session, { text: kept.text, rev: kept.rev });
      if (step.text !== text) showRef.current(step.text);
      return;
    }
    if (step.do === "nothing" || text.length > DRAFT_MAX) return;
    const timer = window.setTimeout(() => {
      const rev = readSynced(session)?.rev ?? 0;
      void putJson("/api/v1/desk/session", {
        channel,
        tab,
        draft: { text, by: deskWindowId(), after: rev },
      })
        .then(async (res) => {
          if (!res.ok) return;
          const body = (await res.json()) as { rev: number | null; newer?: boolean };
          // Written on another device since: the next word brings it here.
          if (body.newer) return;
          writeSynced(session, { text, rev: body.rev ?? rev });
        })
        .catch(() => undefined);
    }, KEEP_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, kept, session, channel, tab, text]);
}
