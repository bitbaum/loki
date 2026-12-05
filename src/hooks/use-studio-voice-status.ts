"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readTtsFailure, studioNoticeShown, type TtsFailure } from "@/lib/voice/tts-failure";

const KEY = "loki.voice.studio-off";
/** Reasons the admin closed the notice for, kept on this device for good: the
 *  notice says the same thing every visit until the cause changes. */
const DISMISSED_KEY = "loki.voice.studio-off.dismissed";

function readDismissed(): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r): r is string => typeof r === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Whether the studio voice works, as far as this browser tab has seen —
 * and if not, why (lib/voice/tts-failure). Kept for the tab's session, so the
 * start screen still says it after End or a reload, and cleared the moment a
 * studio voice plays again (someone accepted Groq's terms in the meantime).
 *
 * `failure` is what happened (the page still falls back to the phone's voice
 * for everyone). `notice` is what is SAID about it: the fix is Groq's admin
 * steps, so only the admin is told, and only until they close it — a
 * dismissal is remembered on this device. `report` returns true only the
 * FIRST time a failure is seen in the session AND it is one to tell: the page
 * says it aloud once, and shows it for as long as it holds.
 */
export function useStudioVoiceStatus(isAdmin: boolean) {
  const [failure, setFailure] = useState<TtsFailure | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const ref = useRef<TtsFailure | null>(null);
  const dismissedRef = useRef<string[]>([]);
  const adminRef = useRef(isAdmin);
  useEffect(() => {
    adminRef.current = isAdmin;
  }, [isAdmin]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const d = readDismissed();
      dismissedRef.current = d;
      setDismissed(d);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    // Deferred, like the settings: storage is an external store, and the
    // first paint without the notice is fine for a screen read once.
    const t = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(KEY);
        if (!raw) return;
        const f = readTtsFailure(JSON.parse(raw));
        if (f.reason === "unreachable") return;
        ref.current = f;
        setFailure(f);
      } catch {
        /* nothing remembered */
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const report = useCallback((f: TtsFailure): boolean => {
    const first =
      ref.current === null && adminRef.current && !dismissedRef.current.includes(f.reason);
    ref.current = f;
    setFailure(f);
    try {
      window.sessionStorage.setItem(KEY, JSON.stringify({ reason: f.reason }));
    } catch {
      /* the notice lasts this page */
    }
    return first;
  }, []);

  const clear = useCallback(() => {
    if (ref.current === null) return;
    ref.current = null;
    setFailure(null);
    try {
      window.sessionStorage.removeItem(KEY);
    } catch {
      /* nothing to forget */
    }
  }, []);

  const told = useCallback(
    (f: TtsFailure | null) =>
      studioNoticeShown(adminRef.current, f, dismissedRef.current) ? f : null,
    [],
  );

  const dismiss = useCallback(() => {
    const f = ref.current;
    if (!f || dismissedRef.current.includes(f.reason)) return;
    const next = [...dismissedRef.current, f.reason];
    dismissedRef.current = next;
    setDismissed(next);
    try {
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      /* private mode: closed for this page view */
    }
  }, []);

  const notice = studioNoticeShown(isAdmin, failure, dismissed) ? failure : null;

  return { failure, notice, told, failureRef: ref, report, clear, dismiss };
}
