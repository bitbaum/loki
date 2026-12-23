/**
 * Every session this runner ended, written down so the terminal can keep it
 * under Earlier with the reason. Beside box-stops.json, which still holds
 * the watchdog's own list for older readers.
 */
import fs from "node:fs";
import path from "node:path";
import { lokiStateFile } from "@/lib/agent-execution/state-dir";
import {
  isWatchdogEnd,
  recentEnds,
  sanitizeSessionEnds,
  sessionEndUnexpected,
  settleSessionEnd,
  type SessionEnd,
  type SessionEndWhy,
} from "@/lib/session-end";

const endsFile = () => lokiStateFile("session-ends.json");
let ends: SessionEnd[] | null = null;

/**
 * Sessions the watchdog stopped and nobody has started again since. The close
 * and the exit that follow a stop belong to it and do not replace its reason
 * (lib/session-end `settleSessionEnd`).
 */
const watchdogStops = new Map<string, SessionEnd>();

/** The watchdog stop this tab was given, until the tab is started again. */
export function watchdogStopOf(tab: string): SessionEnd | null {
  return watchdogStops.get(tab.toLowerCase()) ?? null;
}

/** The tab runs again: its next end is its own. */
export function forgetWatchdogStop(tab: string): void {
  watchdogStops.delete(tab.toLowerCase());
}

function loadEnds(): SessionEnd[] {
  if (ends) return ends;
  try {
    ends = sanitizeSessionEnds(JSON.parse(fs.readFileSync(endsFile(), "utf8")));
  } catch {
    ends = [];
  }
  return ends;
}

function saveEnds(next: SessionEnd[]): void {
  ends = next;
  try {
    fs.mkdirSync(path.dirname(endsFile()), { recursive: true });
    fs.writeFileSync(`${endsFile()}.tmp`, JSON.stringify(ends, null, 2));
    fs.renameSync(`${endsFile()}.tmp`, endsFile());
  } catch (e) {
    console.warn(`[session-ends] could not write: ${(e as Error).message}`);
  }
}

/** Sessions this runner ended in the last two weeks, for the heartbeat. */
export function endedSessions(now = Date.now()): SessionEnd[] {
  return recentEnds(loadEnds(), now);
}

/** True when this tab already has an end written in the last few seconds. */
export function recentlyRecorded(tab: string, now = Date.now(), withinMs = 5_000): boolean {
  const key = tab.toLowerCase();
  return loadEnds().some(
    (e) => e.tab.toLowerCase() === key && now - Date.parse(e.at) >= 0 && now - Date.parse(e.at) < withinMs,
  );
}

/** What each session's box last held, so a crash can say how full it was. */
const lastMemory = new Map<string, { heldBytes: number; capBytes: number; at: number }>()
/** A reading older than this says nothing about how the session ended. */
const MEMORY_FRESH_MS = 2 * 60_000

export function noteBoxMemory(tab: string, heldBytes: number, capBytes: number, now = Date.now()): void {
  lastMemory.set(tab.toLowerCase(), { heldBytes, capBytes, at: now })
}

/** What a session holds now, for its gauge; null when nothing fresh is known. */
export function boxMemory(tab: string, now = Date.now()): { heldBytes: number; capBytes: number } | null {
  const seen = lastMemory.get(tab.toLowerCase())
  return seen && now - seen.at <= MEMORY_FRESH_MS
    ? { heldBytes: seen.heldBytes, capBytes: seen.capBytes }
    : null
}

let endListener: ((end: SessionEnd) => void) | null = null

/** The runner's heal (session-heal.ts) is told about every end written down. */
export function onSessionEnd(fn: (end: SessionEnd) => void): void {
  endListener = fn
}

/** Add what happened after an end: Loki brought it back, or why not. */
export function updateSessionEnd(
  tab: string,
  patch: Pick<SessionEnd, 'resumedAt' | 'notResumed' | 'handedTo'>,
): void {
  const key = tab.toLowerCase()
  saveEnds(loadEnds().map((e) => (e.tab.toLowerCase() === key ? { ...e, ...patch } : e)))
}

/** Loki's own test session leaves no trace in the list of ended work. */
export function forgetSessionEnd(tab: string): void {
  const key = tab.toLowerCase()
  saveEnds(loadEnds().filter((e) => e.tab.toLowerCase() !== key))
}

export function recordSessionEnd(input: {
  tab: string;
  why: SessionEndWhy;
  now?: number;
  heldBytes?: number;
  capBytes?: number;
  exitCode?: number;
  signal?: number;
  outOfMemory?: boolean;
  model?: string;
  effort?: string;
  folder?: string;
  task?: string;
  projectKey?: string;
  provider?: string;
  wasWorking?: boolean;
  snapshotDir?: string;
  filesKept?: boolean;
  snapshotFailed?: string;
}): SessionEnd {
  const now = input.now ?? Date.now();
  const seen = lastMemory.get(input.tab.toLowerCase());
  const measured = input.why === "crash" && seen && now - seen.at < MEMORY_FRESH_MS ? seen : null;
  const heldBytes = input.heldBytes ?? measured?.heldBytes;
  const capBytes = input.capBytes ?? measured?.capBytes;
  const written: SessionEnd = {
    tab: input.tab,
    why: input.why,
    at: new Date(now).toISOString(),
    unexpected: sessionEndUnexpected(input.why, input.wasWorking ?? true),
    ...(heldBytes !== undefined ? { heldBytes } : {}),
    ...(capBytes !== undefined ? { capBytes } : {}),
    ...(input.exitCode !== undefined ? { exitCode: input.exitCode } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
    ...(input.outOfMemory ? { outOfMemory: true } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.effort ? { effort: input.effort } : {}),
    ...(input.folder ? { folder: input.folder } : {}),
    ...(input.task ? { task: input.task } : {}),
    ...(input.projectKey ? { projectKey: input.projectKey } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.snapshotDir ? { snapshotDir: input.snapshotDir } : {}),
    ...(input.filesKept === true || input.filesKept === false ? { filesKept: input.filesKept } : {}),
    ...(input.snapshotFailed ? { snapshotFailed: input.snapshotFailed } : {}),
  };
  const row = settleSessionEnd(watchdogStopOf(input.tab), written);
  if (isWatchdogEnd(row.why)) watchdogStops.set(input.tab.toLowerCase(), row);
  const key = input.tab.toLowerCase();
  saveEnds(recentEnds([row, ...loadEnds().filter((e) => e.tab.toLowerCase() !== key)], now));
  endListener?.(row);
  return row;
}

/** Tests: start from an empty list. */
export function resetSessionEndsForTest(): void {
  ends = [];
  watchdogStops.clear();
}
