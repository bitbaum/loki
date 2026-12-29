"use client";

import Link from "next/link";
import { Cloud, Laptop, Plus, Server } from "lucide-react";
import type { OpenNames } from "./use-session-index";
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";
import { useMachineNames } from "@/hooks/use-machine-names";
import { machineNameFor } from "@/lib/machine-name";
import { useFetch } from "@/hooks/use-fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { HOME_TAB, isHomeTab } from "@/lib/home-terminal";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sourceOfMachine, type TerminalSource } from "@/config/terminal-modes";
import { baseProjectKey } from "@/lib/run-tab";
import { cn } from "@/lib/utils";
import { EarlierSessions } from "./EarlierSessions";
import { SessionRow } from "./SessionRow";
import { openName } from "./session-names";
import { startingRow } from "./starting-row";
import { WaitingStarts } from "./WaitingStarts";

/** Where a group's sessions run, and whether anything can run there now. */
export type MachineStatus = "online" | "offline" | "private" | "unknown";

const STATUS_WORDS: Record<MachineStatus, string | null> = {
  online: null,
  unknown: null,
  offline: "Offline",
  private: "Invite only",
};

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
  activeMachineId = null,
  devices = [],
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
  activeMachineId?: string | null;
  devices?: readonly FleetDeviceSummary[];
  activeTab: string | null;
  status: Partial<Record<TerminalSource, MachineStatus>>;
  onOpen: (where: TerminalSource, tab: string, machineId?: string | null) => void;
  /** Start a session; null when nothing can start here now. */
  onNew: (() => void) | null;
  onResumed: () => void;
}) {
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
  const rows: { where: "cloud" | "machine"; row: SessionIndexRow }[] = [];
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
        rows.push({ where: g, row: startingRow(g, t, folderOf(t)) });
      }
    }
    for (const s of indexed) rows.push({ where: g, row: s });
  }
  // A stable order: a row never moves under the pointer (sorted by latest
  // activity, the list reshuffled as a session printed, and a click landed
  // on the neighbour — walk, 7 Dec 2026). By project, then as the machine lists
  // its tabs, which is how they are numbered.
  const projectOf = (r: SessionIndexRow) =>
    baseProjectKey(r.projectKey || r.tab || "").toLowerCase();
  const placeOf = (r: (typeof rows)[number]) =>
    (tabsBySource[r.where] ?? []).findIndex((t) => t.toLowerCase() === r.row.tab?.toLowerCase());
  rows.sort(
    (a, b) =>
      projectOf(a.row).localeCompare(projectOf(b.row)) ||
      a.where.localeCompare(b.where) ||
      placeOf(a) - placeOf(b),
  );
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
        <h2 className="ui-term-sidebar-head">Open{rows.length > 0 ? ` · ${rows.length}` : ""}</h2>
        {rows.length === 0 ? (
          <p className="ui-term-sidebar-empty">Nothing is open.</p>
        ) : (
          <ul>
            {rows.map(({ where, row: s }) => (
              <SessionRow
                key={`${where}:${s.id}`}
                session={s}
                name={openName(s, openNames[where], timeZone)}
                active={where === source && s.tab?.toLowerCase() === activeTab?.toLowerCase()}
                onOpen={() => s.tab && onOpen(where, s.tab)}
              />
            ))}
          </ul>
        )}
      </section>
      <WaitingStarts sessions={sessions} onChanged={onResumed} />
      <EarlierSessions
        sessions={sessions}
        project={activeTab && !isHomeTab(activeTab) ? baseProjectKey(activeTab) : null}
        onResumed={onResumed}
      />
      {/* Every device on the account (laptops, Tlonix computers, always-on
          Hetzner servers, Loki Cloud): each row opens that device's own terminal
          (with tool & Zellij session picker). */}
      <footer className="ui-term-sidebar-foot">
        {devices.length > 0
          ? devices.map((d) => {
              const targetSource: "cloud" | "machine" = d.channel === "cloud" ? "cloud" : "machine";
              const homeHere =
                isHomeTab(activeTab) &&
                targetSource === source &&
                (d.channel === "cloud" ||
                  (activeMachineId ? d.machineId === activeMachineId : !activeMachineId));
              const Icon = d.kind === "cloud" ? Cloud : d.kind === "server" ? Server : Laptop;
              return (
                <button
                  key={d.id}
                  type="button"
                  className={cn(
                    "ui-term-sidebar-machine",
                    homeHere && "ui-term-sidebar-row-active",
                  )}
                  onClick={() => onOpen(targetSource, HOME_TAB, d.machineId)}
                  title={
                    d.offload
                      ? `${d.name} · ${d.offload.pressure.detail}`
                      : `Open the terminal on ${d.name}`
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-left">{d.name}</span>
                  {d.offload && d.online ? (
                    <span className="text-status-warning">tight</span>
                  ) : (
                    <span className={d.online ? "text-status-positive" : "text-text-muted"}>
                      {d.online ? "online" : "offline"}
                    </span>
                  )}
                </button>
              );
            })
          : machines.map((g) => {
              const st = status[g] ?? "unknown";
              const homeHere = isHomeTab(activeTab) && g === source;
              return (
                <button
                  key={g}
                  type="button"
                  className={cn(
                    "ui-term-sidebar-machine",
                    homeHere && "ui-term-sidebar-row-active",
                  )}
                  onClick={() => onOpen(g, HOME_TAB)}
                  title={`Open the terminal on ${machineNameFor(names, g)}`}
                >
                  {mark(g)}
                  <span className="min-w-0 flex-1 truncate text-left">
                    {machineNameFor(names, g)}
                  </span>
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
