"use client";

import type { OpenNames } from "./use-session-index";
import { useMachineNames } from "@/hooks/use-machine-names";
import { modelLabel } from "@/lib/claude-transcript";
import { machineNameFor } from "@/lib/machine-name";
import { useState } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { Cloud, Laptop, Plus, SquareTerminal } from "lucide-react";
import { HOME_TAB, isHomeTab } from "@/lib/home-terminal";
import Link from "next/link";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sourceOfMachine, type TerminalSource } from "@/config/terminal-modes";
import { baseProjectKey } from "@/lib/run-tab";
import { cn } from "@/lib/utils";
import { EarlierAction } from "./EarlierAction";
import { CarryOnButton, offersAnotherTool } from "./CarryOnSheet";
import { openName, resumeSession, sessionFullTitle, sessionLine } from "./TerminalSessionList";
import { STATE_DOT, STATE_WORD } from "./session-state";
import { SessionTitleTip } from "./SessionTitleTip";
import { providerLabel } from "@/lib/agent-labels";
import { WaitingStartRow, waitingStarts } from "./WaitingStarts";
import {
  earlierNewestFirst,
  earlierSessionStatus,
  sessionPlaceLine,
} from "@/lib/session-list-display";

/** A tab the machine has open that the session index has not read yet. */
function startingRow(
  where: "cloud" | "machine",
  tab: string,
  place?: { folder?: string | null; branch?: string | null },
): SessionIndexRow {
  return {
    id: `starting:${where}:${tab}`,
    tab,
    projectKey: tab,
    machine: where === "machine" ? "local" : "cloud",
    folder: place?.folder ?? null,
    branch: place?.branch ?? null,
    provider: null,
    origin: "loki_pty",
    liveness: "live_pty",
    state: "queued",
    waitingReason: null,
    title: null,
    model: null,
    effort: null,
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

/** "Claude", "Codex" — the CLI a session runs, as a person names it. */
function agentOf(provider: string | null): string | null {
  if (!provider) return null;
  if (provider.toLowerCase() === "agent") return providerLabel("cursor");
  return providerLabel(provider.toLowerCase());
}

/** Where a group's sessions run, and whether anything can run there now. */
export type MachineStatus = "online" | "offline" | "private" | "unknown";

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
  openNames = {},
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
  /** What each open session is called, as on its tab and in the header. */
  openNames?: OpenNames;
  sources: readonly TerminalSource[];
  source: TerminalSource;
  activeTab: string | null;
  status: Partial<Record<TerminalSource, MachineStatus>>;
  onOpen: (where: TerminalSource, tab: string) => void;
  /** Start a session; null when nothing can start here now. */
  onNew: (() => void) | null;
  onResumed: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const timeZone = useSessionTimeZone();
  const machines = sources.filter(
    (s): s is "cloud" | "machine" => s === "cloud" || s === "machine",
  );
  const { data: projectDirs } = useFetch<{
    projects?: { name: string; dirPath: string | null }[];
  }>("/api/agent/projects");
  const folderOf = (tab: string) => {
    const fromSession = sessions.find(
      (s) =>
        s.folder &&
        (s.projectKey.toLowerCase() === tab.toLowerCase() ||
          s.tab?.toLowerCase() === tab.toLowerCase()),
    );
    if (fromSession?.folder) return { folder: fromSession.folder, branch: fromSession.branch };
    const project = projectDirs?.projects?.find((p) => p.name.toLowerCase() === tab.toLowerCase());
    return { folder: project?.dirPath ?? null, branch: null };
  };
  const owned = sessions.filter((s) => s.tab && sourceOfMachine(s.machine));

  // One list, newest first, the way a coding agent's own app lists its
  // conversations (G, 7 Dec 2026, a screenshot of Claude's): where a session
  // runs is a small mark on its row, not a heading over it.
  const rows: { where: "cloud" | "machine"; row: SessionIndexRow; home: boolean }[] = [];
  for (const g of machines) {
    const indexed = owned.filter(
      (s) => s.liveness === "live_pty" && sourceOfMachine(s.machine) === g,
    );
    const known = new Set(indexed.map((s) => s.tab?.toLowerCase()));
    for (const t of tabsBySource[g] ?? []) {
      if (isHomeTab(t)) continue; // the machine's own terminal: its footer line
      // Listed under Earlier already: it ended, and this list is a beat behind.
      const over = owned.some(
        (s) => s.liveness !== "live_pty" && s.tab?.toLowerCase() === t.toLowerCase(),
      );
      if (!over && !known.has(t.toLowerCase())) {
        rows.push({
          where: g,
          row: startingRow(g, t, folderOf(t)),
          home: false,
        });
      }
    }
    for (const s of indexed) rows.push({ where: g, row: s, home: false });
  }
  // A stable order: a row never moves under the pointer (sorted by latest
  // activity, the list reshuffled as a session printed, and a click landed
  // on the neighbour — walk, 7 Dec 2026). Home terminals first, then by
  // project, then as the machine lists its tabs, which is how they are numbered.
  const projectOf = (r: SessionIndexRow) =>
    baseProjectKey(r.projectKey || r.tab || "").toLowerCase();
  const placeOf = (r: (typeof rows)[number]) =>
    (tabsBySource[r.where] ?? []).findIndex((t) => t.toLowerCase() === r.row.tab?.toLowerCase());
  rows.sort(
    (a, b) =>
      Number(b.home) - Number(a.home) ||
      projectOf(a.row).localeCompare(projectOf(b.row)) ||
      a.where.localeCompare(b.where) ||
      placeOf(a) - placeOf(b),
  );
  const earlier = earlierNewestFirst(owned.filter((s) => s.liveness === "ended_resumable")).slice(
    0,
    EARLIER_MAX,
  );
  const waiting = waitingStarts(sessions);
  const unexpectedEarlier = earlier.filter((s) => s.ended?.unexpected || s.stopped);

  async function resume(s: SessionIndexRow) {
    setBusy(s.id);
    const r = await resumeSession(s);
    setNote(r.note);
    setBusy(null);
    if (r.ok) onResumed();
  }

  const names = useMachineNames();
  const mark = (where: "cloud" | "machine") =>
    where === "cloud" ? (
      <Cloud className="h-3.5 w-3.5" aria-label="Loki Cloud" />
    ) : (
      <Laptop className="h-3.5 w-3.5" aria-label={names.local} />
    );

  return (
    <nav className="ui-term-sidebar" aria-label="Sessions">
      {onNew && (
        <button type="button" className="ui-term-sidebar-new" onClick={onNew}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New session
        </button>
      )}
      <section className="ui-term-sidebar-group">
        <h2 className="ui-term-sidebar-head">Open</h2>
        {rows.length === 0 ? (
          <p className="ui-term-sidebar-empty">
            {unexpectedEarlier.length > 0
              ? "The last session ended. Resume it under Earlier."
              : "Nothing open. Start one above."}
          </p>
        ) : (
          <ul>
            {rows.map(({ where, row: s, home }) => {
              const active = where === source && s.tab?.toLowerCase() === activeTab?.toLowerCase();
              // The same name as its tab and the header (R112).
              const title = home ? `Home terminal` : openName(s, openNames[where], timeZone);
              const full = home || !s.title ? title : sessionFullTitle(s, timeZone);
              const meta = home
                ? `Claude Code on ${machineNameFor(names, where)}`
                : s.id.startsWith("starting:")
                  ? "Starting"
                  : [
                      agentOf(s.provider),
                      s.model && modelLabel(s.model),
                      STATE_WORD[s.state],
                      s.branch,
                    ]
                      .filter(Boolean)
                      .join(" · ");
              return (
                <li key={`${where}:${s.id}`}>
                  <button
                    type="button"
                    className={cn("ui-term-sidebar-row", active && "ui-term-sidebar-row-active")}
                    aria-current={active ? "true" : undefined}
                    onClick={() => s.tab && onOpen(where, s.tab)}
                  >
                    <span className="ui-term-sidebar-mark" aria-hidden="true">
                      {home ? (
                        <SquareTerminal className="h-4 w-4 text-text-tertiary" />
                      ) : (
                        <span className={STATE_DOT[s.state]} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <SessionTitleTip
                        short={title}
                        full={full}
                        className="ui-term-sidebar-title"
                        nested
                      />
                      <span className="ui-term-sidebar-meta">{meta}</span>
                    </span>
                    <span className="ui-term-sidebar-where">{mark(where)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {waiting.length > 0 && (
        <section className="ui-term-sidebar-group">
          <h2 className="ui-term-sidebar-head">Waiting to start</h2>
          <ul>
            {waiting.map((s) => (
              <WaitingStartRow
                key={s.id}
                session={s}
                name={sessionLine(s, timeZone)}
                classes={{
                  row: "ui-term-sidebar-earlier",
                  title: "ui-term-sidebar-title",
                  meta: "ui-term-sidebar-meta-wrap",
                  action: "ui-btn-secondary ui-term-sidebar-resume",
                }}
                onChanged={onResumed}
              />
            ))}
          </ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section className="ui-term-sidebar-group">
          <h2 className="ui-term-sidebar-head">Earlier</h2>
          <ul>
            {earlier.map((s) => {
              const status = earlierSessionStatus(s, undefined, timeZone);
              const short = sessionLine(s, timeZone);
              const full = sessionFullTitle(s, timeZone);
              return (
                <li key={s.id} className="ui-term-sidebar-earlier">
                  <span className="ui-term-sidebar-mark" aria-hidden="true">
                    <span
                      className={
                        s.ended?.unexpected || s.stopped
                          ? "ui-dot ui-dot-negative"
                          : "ui-dot ui-dot-neutral"
                      }
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <SessionTitleTip
                      short={short}
                      full={full}
                      className="ui-term-sidebar-title"
                      onOpen={() => setDetails(details === s.id ? null : s.id)}
                    />
                    <span className="ui-term-sidebar-meta">{sessionPlaceLine(s)}</span>
                    <span className="ui-term-sidebar-meta-wrap">{status.reason}</span>
                    {details === s.id ? (
                      <span className="ui-term-sidebar-meta-wrap">
                        {[full, sessionPlaceLine(s), status.reason].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                    {(details === s.id || offersAnotherTool(s)) && s.tab ? (
                      <CarryOnButton tab={s.tab} name={short} onChanged={onResumed} />
                    ) : null}
                  </span>
                  <span className="ui-term-sidebar-earlier-actions">
                    <span className="ui-term-sidebar-where">
                      {mark(sourceOfMachine(s.machine) === "machine" ? "machine" : "cloud")}
                    </span>
                    <EarlierAction
                      session={s}
                      busy={busy === s.id}
                      action={status.action}
                      name={short}
                      className="ui-btn-secondary ui-term-sidebar-resume"
                      onResume={() => void resume(s)}
                      onChanged={onResumed}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
          {note && <p className="ui-term-sidebar-empty">{note}</p>}
        </section>
      )}
      {/* The machines, once, at the bottom: each line opens that machine's
          own terminal (Claude Code in no project); "Compute" shows them all. */}
      <footer className="ui-term-sidebar-foot">
        {machines.map((g) => {
          const st = status[g] ?? "unknown";
          const homeHere = isHomeTab(activeTab) && g === source;
          return (
            <button
              key={g}
              type="button"
              className={cn("ui-term-sidebar-machine", homeHere && "ui-term-sidebar-row-active")}
              onClick={() => onOpen(g, HOME_TAB)}
              title={`Open the terminal on ${machineNameFor(names, g)}`}
            >
              {mark(g)}
              <span className="min-w-0 flex-1 truncate text-left">{machineNameFor(names, g)}</span>
              <span className={st === "online" ? "text-status-positive" : "text-text-muted"}>
                {st === "online" ? "online" : (STATUS_WORDS[st] ?? "…").toLowerCase()}
              </span>
            </button>
          );
        })}
        <Link href="/compute" className="ui-term-sidebar-machines-link">
          Compute
        </Link>
      </footer>
    </nav>
  );
}
