"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useControlProjectStream } from "@/hooks/use-control-project-stream";
import type { FastProjectState } from "@/lib/control-fast-state";
import { sessionStatusOf, sessionStatusWords, type SessionStatus } from "@/lib/session-status";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { isNewsworthy } from "@/lib/terminal-session-status";

/** A session the person is not looking at just finished or started waiting on them. */
export type SessionNotice = { tab: string; status: SessionStatus; words: string };

const NOTICE_MS = 10_000;
/** The index is a database read: a burst of changes asks for it once. */
const SETTLE_MS = 1_000;

/**
 * The one piece of news worth interrupting for: another session finished,
 * stopped, or needs you. Its status is the session index's, like every other
 * label on the page; the live stream only says "something changed, read it
 * again", so a tab and its row cannot disagree.
 */
export function useSessionNews(
  sessions: readonly SessionIndexRow[],
  machine: string,
  activeTab: string | null,
  refresh: () => void,
) {
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  const previous = useRef<Record<string, SessionStatus>>({});

  useEffect(() => {
    const next: Record<string, SessionStatus> = {};
    let news: SessionNotice | null = null;
    for (const s of sessions) {
      if (!s.tab || s.machine !== machine || s.liveness !== "live_pty") continue;
      const status = sessionStatusOf(s);
      const key = `${machine}:${s.tab}`;
      next[key] = status;
      if (s.tab !== activeTab && isNewsworthy(previous.current[key], status)) {
        // "Needs you" outranks "finished" when both arrive in one answer.
        if (!news || status === "needs-you")
          news = { tab: s.tab, status, words: sessionStatusWords(s) };
      }
    }
    previous.current = { ...previous.current, ...next };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- news is the difference between two answers
    if (news) setNotice(news);
  }, [sessions, machine, activeTab]);

  const seen = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPatches = useCallback(
    (patches: FastProjectState[]) => {
      const now = JSON.stringify(
        patches.map((p) => [p.tab, p.currentPrompt?.startedAt, p.readyAt, p.session?.status]),
      );
      if (now === seen.current) return;
      seen.current = now;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(refresh, SETTLE_MS);
    },
    [refresh],
  );
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const ignore = useCallback(() => {}, []);
  useControlProjectStream({ onPatches, onPresence: ignore, onRunnerConnected: ignore });

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);

  // The news is about somewhere else; once you are there, it has been read.
  const visible = notice && notice.tab !== activeTab ? notice : null;
  return { notice: visible, dismissNotice: () => setNotice(null) };
}
