"use client";

import { useState } from "react";
import { ChevronRight, Plus, SquareTerminal } from "lucide-react";
import { isHomeTab } from "@/lib/home-terminal";
import type { SessionState } from "@/lib/execution-status";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sourceOfMachine, type TerminalSource } from "@/config/terminal-modes";
import { cn } from "@/lib/utils";
import { resumeSession, sessionLine } from "./TerminalSessionList";

const STATE_DOT: Record<SessionState, string> = {
  working: "ui-dot ui-dot-positive",
  waiting: "ui-dot ui-dot-warning",
  failed: "ui-dot ui-dot-negative",
  queued: "ui-dot ui-dot-neutral",
  idle: "ui-dot ui-dot-neutral",
  done: "ui-dot ui-dot-neutral",
};

/** A tab the machine has open that the session index has not read yet. */
function startingRow(where: "cloud" | "machine", tab: string): SessionIndexRow {
  return {
    id: `starting:${where}:${tab}`,
    tab,
    projectKey: tab,
    machine: where === "machine" ? "local" : "cloud",
    folder: null,
    provider: null,
    origin: "loki_pty",
    liveness: "live_pty",
    state: "queued",
    waitingReason: null,
    title: null,
    model: null,
    runId: null,
    sessionId: null,
    lastActivityAt: null,
    lastOutputAt: null,
    children: null,
    heavyLockSince: null,
    heavyLockWaitSince: null,
    keptOpen: null,
    providerAuth: "unknown",
    openUrl: null,
  };
}

const AGENT_LABEL: Record<string, string> = {
  claude: "Claude",
  codex: "Codex",
  gemini: "Gemini",
  grok: "Grok",
  cursor: "Cursor",
  agent: "Cursor",
  opencode: "OpenCode",
};

/** "Claude", "Codex" — the CLI a session runs, as a person names it. */
function agentOf(provider: string | null): string | null {
  if (!provider) return null;
  return AGENT_LABEL[provider.toLowerCase()] ?? provider;
}

/** A session's second line: what it is doing, and on which model. */
const STATE_WORD: Record<SessionState, string> = {
  working: "Working",
  waiting: "Asking you",
  failed: "Stopped with an error",
  queued: "Waiting for a place",
  idle: "Ready",
  done: "Finished",
};

/** Where a group's sessions run, and whether anything can run there now. */
export type MachineStatus = "online" | "offline" | "private" | "unknown";

const GROUP_LABEL: Record<"cloud" | "machine", string> = {
  cloud: "Cloud",
  machine: "This computer",
};

const STATUS_WORDS: Record<MachineStatus, string | null> = {
  online: null,
  unknown: null,
  offline: "Offline",
  private: "Invite only",
};

/** How many ended sessions "Earlier" lists before it stops. */
const EARLIER_MAX = 8;

/**
 * Every session, on every machine, in one column: what Claude Code's own
 * sidebar is. It replaced a row of pills (Cloud / Your computer, "This
 * computer online", "3 open · 180 to resume", "Claude, Codex signed in ·
 * Claude: sign in again soon") and a tab strip that showed one machine at a
 * time. Picking a session on the other machine switches to it.
 */
export function TerminalSidebar({
  sessions,
  tabsBySource,
  sources,
  source,
  activeTab,
  status,
  onOpen,
  onNew,
  onResumed,
}: {
  sessions: readonly SessionIndexRow[];
  /** Each machine's open tabs: its home terminal is listed from these. */
  tabsBySource: Partial<Record<TerminalSource, readonly string[]>>;
  sources: readonly TerminalSource[];
  source: TerminalSource;
  activeTab: string | null;
  status: Partial<Record<TerminalSource, MachineStatus>>;
  onOpen: (where: TerminalSource, tab: string) => void;
  /** Start a session; null when nothing can start here now. */
  onNew: (() => void) | null;
  onResumed: () => void;
}) {
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const groups = sources.filter((s): s is "cloud" | "machine" => s === "cloud" || s === "machine");
  const owned = sessions.filter((s) => s.tab && sourceOfMachine(s.machine));
  const earlier = owned.filter((s) => s.liveness === "ended_resumable").slice(0, EARLIER_MAX);

  async function resume(s: SessionIndexRow) {
    setBusy(s.id);
    const r = await resumeSession(s);
    setNote(r.note);
    setBusy(null);
    if (r.ok) onResumed();
  }

  return (
    <nav className="ui-term-sidebar" aria-label="Sessions">
      {onNew && (
        <button type="button" className="ui-term-sidebar-new" onClick={onNew}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New session
        </button>
      )}
      {groups.map((g) => {
        const indexed = owned.filter(
          (s) => s.liveness === "live_pty" && sourceOfMachine(s.machine) === g,
        );
        // The machine's own open-tab list is read every few seconds, the
        // session index every fifteen: a session just started is listed from
        // the first, as "Starting…", instead of not at all for half a minute.
        const known = new Set(indexed.map((s) => s.tab?.toLowerCase()));
        const fresh = (tabsBySource[g] ?? [])
          .filter((t) => !isHomeTab(t) && !known.has(t.toLowerCase()))
          .map((t) => startingRow(g, t));
        const live = [...indexed, ...fresh];
        const words = STATUS_WORDS[status[g] ?? "unknown"];
        // The machine's own Claude Code (lib/home-terminal), first in its group.
        const home = (tabsBySource[g] ?? []).find((t) => isHomeTab(t)) ?? null;
        const homeActive = home !== null && g === source && isHomeTab(activeTab);
        return (
          <section key={g} className="ui-term-sidebar-group">
            <h2 className="ui-term-sidebar-head">
              {GROUP_LABEL[g]}
              {words && <span className="ui-term-sidebar-status">{words}</span>}
            </h2>
            {home && (
              <button
                type="button"
                className={cn("ui-term-sidebar-row", homeActive && "ui-term-sidebar-row-active")}
                aria-current={homeActive ? "true" : undefined}
                onClick={() => onOpen(g, home)}
              >
                <SquareTerminal
                  className="h-4 w-4 shrink-0 text-text-tertiary"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="ui-term-sidebar-title">Home terminal</span>
                  <span className="ui-term-sidebar-meta">Claude Code, in no project</span>
                </span>
              </button>
            )}
            {live.length === 0 && !home ? (
              <p className="ui-term-sidebar-empty">Nothing open</p>
            ) : (
              <ul>
                {live.map((s) => {
                  const active = g === source && s.tab?.toLowerCase() === activeTab?.toLowerCase();
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        className={cn(
                          "ui-term-sidebar-row",
                          active && "ui-term-sidebar-row-active",
                        )}
                        aria-current={active ? "true" : undefined}
                        onClick={() => s.tab && onOpen(g, s.tab)}
                      >
                        <span className="ui-term-sidebar-mark" aria-hidden="true">
                          <span className={STATE_DOT[s.state]} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="ui-term-sidebar-title">{sessionLine(s)}</span>
                          <span className="ui-term-sidebar-meta">
                            {s.id.startsWith("starting:")
                              ? "Starting…"
                              : [agentOf(s.provider), s.model, STATE_WORD[s.state]]
                                  .filter(Boolean)
                                  .join(" · ")}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {earlier.length > 0 && (
        <section className="ui-term-sidebar-group">
          <button
            type="button"
            className="ui-term-sidebar-head ui-term-sidebar-toggle"
            aria-expanded={earlierOpen}
            onClick={() => setEarlierOpen((v) => !v)}
          >
            <ChevronRight
              className={cn("h-3.5 w-3.5 transition-transform", earlierOpen && "rotate-90")}
              aria-hidden="true"
            />
            Earlier
          </button>
          {earlierOpen && (
            <ul>
              {earlier.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className="ui-term-sidebar-row"
                    disabled={busy === s.id}
                    onClick={() => void resume(s)}
                    title="Reopen this session where it stopped"
                  >
                    <span className="ui-term-sidebar-mark" aria-hidden="true">
                      <span className="ui-dot ui-dot-neutral" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="ui-term-sidebar-title">{sessionLine(s)}</span>
                      <span className="ui-term-sidebar-meta">
                        {busy === s.id ? "Reopening…" : "Resume"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {note && <p className="ui-term-sidebar-empty">{note}</p>}
        </section>
      )}
    </nav>
  );
}
