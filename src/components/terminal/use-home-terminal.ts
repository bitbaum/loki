"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/api/fetch";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { HOME_TAB, isHomeTab, type HomeMux } from "@/lib/home-terminal";

export type HomeTerminalState =
  /** Not asked for (a project was named, or the builder is not there). */
  | { state: "off" }
  | { state: "opening" }
  | { state: "open"; mux: HomeMux; attach: string | null; sealed?: boolean }
  /** This account has no home terminal on this machine: show its sessions. */
  | { state: "refused" }
  | { state: "failed"; error: string };

const POLL_MS = 1200;
const GIVE_UP_MS = 30_000;
/** After the builder said "open", how long the tab may take to be listed. */
const HOME_TAB_WAIT_MS = 15_000;

/**
 * Ask a machine's builder for its home terminal (lib/home-terminal) and say
 * how that went. Asked once per machine each time the page is shown; the
 * builder answers "already open" when it is, so asking again costs nothing.
 */
export function useHomeTerminal(
  channel: BuilderChannel,
  wanted: boolean,
): HomeTerminalState & { retry: () => void } {
  const [byChannel, setByChannel] = useState<Partial<Record<BuilderChannel, HomeTerminalState>>>(
    {},
  );
  const asked = useRef(new Set<BuilderChannel>());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const askedSet = asked.current;
    if (!wanted || askedSet.has(channel)) return;
    askedSet.add(channel);
    let gone = false;
    let settled = false;
    const set = (next: HomeTerminalState) => {
      if (gone) return;
      if (next.state !== "opening") settled = true;
      setByChannel((all) => ({ ...all, [channel]: next }));
    };
    set({ state: "opening" });
    void (async () => {
      try {
        const res = await postJson("/api/terminal/home", { channel });
        const body = (await res.json().catch(() => ({}))) as {
          commandId?: string;
          error?: string;
        };
        if (res.status === 403) return set({ state: "refused" });
        if (!res.ok || !body.commandId) {
          return set({ state: "failed", error: body.error ?? "The terminal did not open." });
        }
        const until = Date.now() + GIVE_UP_MS;
        while (!gone && Date.now() < until) {
          await new Promise((r) => setTimeout(r, POLL_MS));
          const poll = await fetch(`/api/terminal/home?command=${body.commandId}`, {
            cache: "no-store",
          });
          const answer = (await poll.json().catch(() => ({}))) as {
            state?: string;
            mux?: HomeMux;
            attach?: string | null;
            sealed?: boolean;
            error?: string;
          };
          if (answer.state === "open") {
            return set({
              state: "open",
              mux: answer.mux ?? "none",
              attach: answer.attach ?? null,
              ...(answer.sealed === true ? { sealed: true } : {}),
            });
          }
          if (answer.state === "failed") {
            return set({ state: "failed", error: answer.error ?? "The terminal did not open." });
          }
        }
        set({
          state: "failed",
          error: "The computer did not answer. It may be restarting — try again in a minute.",
        });
      } catch {
        set({ state: "failed", error: "The terminal did not open. Check your connection." });
      }
    })();
    return () => {
      gone = true;
      // Left before an answer (a re-render that changed `wanted`, or React's
      // own second run in development): ask again next time. Kept in `asked`,
      // the page stayed on "Opening the terminal…" for good — nothing was
      // left polling and nothing would ask again.
      if (!settled) askedSet.delete(channel);
    };
  }, [channel, wanted, attempt]);

  const retry = useCallback(() => {
    asked.current.delete(channel);
    setAttempt((n) => n + 1);
  }, [channel]);

  const current: HomeTerminalState = wanted
    ? (byChannel[channel] ?? { state: "opening" })
    : { state: "off" };
  return { ...current, retry };
}

/**
 * The home terminal as the page's front: asked for when no project was named,
 * selected once the builder has it open, and until then nothing else is put
 * in its place (a person's own choice of tab always wins).
 */
export function useHomeFront(
  channel: BuilderChannel,
  wanted: boolean,
  tabs: readonly string[],
  userSelection: string | null,
) {
  const home = useHomeTerminal(channel, wanted);
  const homeOpen = tabs.some((t) => isHomeTab(t));
  // "Open" said, and the tab never came: a Fleet Runner older than the home
  // terminal (0.8.71 on the owner's laptop, 7 Dec 2026) answers ok and opens
  // nothing under that name. The page waited on "Opening the terminal…" for
  // good, with the computer's own sessions hidden behind it.
  const [missing, setMissing] = useState<ReadonlySet<BuilderChannel>>(() => new Set());
  const neverCame = missing.has(channel) && !homeOpen;
  useEffect(() => {
    if (!wanted || home.state !== "open" || homeOpen || missing.has(channel)) return;
    const timer = setTimeout(
      () => setMissing((all) => new Set(all).add(channel)),
      HOME_TAB_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [wanted, home.state, homeOpen, missing, channel]);
  const homeTab = wanted && homeOpen ? HOME_TAB : null;
  // Sessions already open on this computer are never hidden behind a home
  // terminal that did not come: they are shown instead.
  const giveWay = tabs.length > 0 && (neverCame || home.state === "failed");
  const homePending =
    wanted &&
    !userSelection &&
    !homeOpen &&
    !giveWay &&
    !neverCame &&
    (home.state === "opening" || home.state === "open" || home.state === "failed");
  return { home, homeTab, homePending };
}
