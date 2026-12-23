"use client";

import { memoryGauge } from "@/lib/session-memory";
import { resumeAfterStopPrompt, type BoxStopWhy } from "@/lib/agent-execution/box-watch";
import { resumeAfterEndPrompt, type SessionEnd } from "@/lib/session-end";
import { useMachineNames } from "@/hooks/use-machine-names";
import { modelLabel } from "@/lib/claude-transcript";
import { machineNameFor } from "@/lib/machine-name";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SESSION_STATE_LABEL, type SessionState } from "@/lib/execution-status";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { SESSION_KEEP_LINE } from "@/lib/session-keep";
import { WaitingStartRow, waitingStarts } from "./WaitingStarts";
import { EarlierAction } from "./EarlierAction";
import { readableTabName } from "./terminal-tab-order";
import {
  earlierDistinguisher,
  earlierNewestFirst,
  earlierSessionStatus,
  fullSessionTitle,
  sessionPlaceLine,
  sessionDisplayTitle,
  untitledSessionTitle,
} from "@/lib/session-list-display";
import { SessionTitleTip } from "./SessionTitleTip";
import { sourceOfMachine } from "@/config/terminal-modes";
import type { OpenNames } from "./use-session-index";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";

const STATE_DOT: Record<SessionState, string> = {
  working: "ui-dot-positive",
  waiting: "ui-dot-warning",
  failed: "ui-dot-negative",
  queued: "ui-dot-neutral",
  idle: "ui-dot-neutral",
  done: "ui-dot-neutral",
};

/** The builder's refusal of a queued resume, in its words; null while it may still work. */
async function refusalOf(statusUrl: string, tries = 10): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const body = (await fetch(statusUrl)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as {
      executed?: boolean;
      rejected?: boolean;
      rejectedReason?: string;
      held?: { line?: string };
    } | null;
    if (body?.rejected) {
      return `It was not reopened: ${(body.rejectedReason ?? "the computer refused it").replace(/^session-ended:\s*/, "")}`;
    }
    if (body?.held?.line) return `It is waiting to be reopened. ${body.held.line}`;
    if (body?.executed) return null;
  }
  return null;
}

/**
 * Reopen an ended session in its own folder, on its own conversation: what
 * "Resume" does in the session list and in the Terminal's sidebar.
 */
export async function resumeSession(
  s: Pick<SessionIndexRow, "tab" | "projectKey" | "title" | "folder" | "runId" | "provider"> & {
    stopped?: { why: BoxStopWhy } | null;
    ended?: SessionEnd | null;
  },
): Promise<{ ok: boolean; note: string }> {
  if (!s.tab) return { ok: false, note: "This session has no tab to reopen." };
  try {
    const res = await fetch("/api/control/tab-inject", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tab: s.tab,
        session: "resume",
        ...(s.runId ? { runId: s.runId } : {}),
        prompt: s.ended
          ? resumeAfterEndPrompt(s.ended)
          : resumeAfterStopPrompt(s.stopped?.why ?? null, s.folder ?? null),
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      error?: string;
      statusUrl?: string;
    } | null;
    if (!res.ok) {
      const raw = body?.error ?? "";
      const note = /home terminal|POST \/api\//i.test(raw)
        ? "This session cannot be reopened from here. Open its details, or start a new session."
        : raw && !/[{[]/.test(raw) && raw.length < 160
          ? raw
          : "Could not resume this session.";
      return { ok: false, note };
    }
    const refused = body?.statusUrl ? await refusalOf(body.statusUrl) : null;
    if (refused) return { ok: false, note: refused };
    return { ok: true, note: `${sessionLine(s)} is being reopened.` };
  } catch {
    return { ok: false, note: "Could not reach Loki. Check your connection and try again." };
  }
}

/** "Heidi · drills and verb forms" — the project, then what the session is for. */
/** "…/corner-shop/11111111": the end of a folder says which project and worktree. */
export function folderTail(folder: string): string {
  return earlierDistinguisher(folder) ?? folder;
}

export function sessionLine(
  s: Pick<SessionIndexRow, "projectKey" | "title"> & {
    lastActivityAt?: string | null;
    ended?: { at: string } | null;
    folder?: string | null;
    branch?: string | null;
  },
  timeZone?: string,
): string {
  return sessionDisplayTitle(
    readableTabName(s.projectKey),
    s.title,
    s.ended?.at ?? s.lastActivityAt,
    timeZone,
    { folder: s.folder, branch: s.branch },
  );
}

/** An open session under the name its tab and the header show (R112). */
export function openName(
  s: SessionIndexRow,
  names: Readonly<Record<string, string>> | undefined,
  timeZone?: string,
): string {
  return names?.[s.tab?.toLowerCase() ?? ""] ?? sessionLine(s, timeZone);
}

/** The stored title, including a brief or path the short line hid. */
export function sessionFullTitle(
  s: Pick<SessionIndexRow, "projectKey" | "title"> & {
    lastActivityAt?: string | null;
    ended?: { at: string } | null;
    folder?: string | null;
    branch?: string | null;
  },
  timeZone?: string,
): string {
  const project = readableTabName(s.projectKey);
  const untitled = untitledSessionTitle(s.ended?.at ?? s.lastActivityAt, timeZone);
  const full = fullSessionTitle(s.title, untitled);
  if (
    !full ||
    full === untitled ||
    full === project ||
    full.toLowerCase() === project.toLowerCase()
  ) {
    return sessionDisplayTitle(project, null, s.ended?.at ?? s.lastActivityAt, timeZone, {
      folder: s.folder,
      branch: s.branch,
    });
  }
  return `${project} · ${full}`;
}

/**
 * Every session, on every machine, behind one chip: the ones open now, and
 * the ones that ended but can be picked up where they stopped. One action a
 * row: Open a live one, Resume an ended one.
 *
 * Until now the Terminal showed only the tabs a builder had open this minute.
 * A lane that finished overnight was gone from the page, and the way back to
 * its work was a new session that knew nothing about it (owner, 2026-12-05).
 */
export function TerminalSessionList({
  sessions,
  openNames = {},
  onOpen,
  onChanged,
}: {
  sessions: readonly SessionIndexRow[];
  /** What each open session is called, as on its tab and in the header. */
  openNames?: OpenNames;
  /** Show a live session's tab (and switch to its machine). */
  onOpen: (session: SessionIndexRow) => void;
  /** Something was resumed: read the list again. */
  onChanged: () => void;
}) {
  const names = useMachineNames();
  const timeZone = useSessionTimeZone();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const owned = sessions.filter((s) => s.tab);
  // Sessions on the person's machines that Loki did not start: the AI tools'
  // own lists and the hooks tell of them (PRD 6.5.1 points 4 and 5). They are
  // listed so this list matches the CLI's; they cannot be opened here yet.
  const outside = sessions.filter((s) => !s.tab && s.state !== "done" && s.state !== "failed");
  if (owned.length === 0 && outside.length === 0) return null;
  const live = owned.filter((s) => s.liveness === "live_pty");
  const resumable = earlierNewestFirst(owned.filter((s) => s.liveness === "ended_resumable"));
  const waiting = waitingStarts(sessions);
  const asking = live.filter((s) => s.state === "waiting").length;

  async function resume(s: SessionIndexRow) {
    setBusy(s.id);
    setNote(null);
    const r = await resumeSession(s);
    setNote(r.note);
    if (r.ok) onChanged();
    setBusy(null);
  }

  const row = (s: SessionIndexRow) => {
    // Hook and census rows are listed as ended_resumable even while they
    // still run: they are not Loki's Earlier, and they keep their own state.
    const ended = Boolean(s.tab) && s.liveness === "ended_resumable";
    const status = ended ? earlierSessionStatus(s, undefined, timeZone) : null;
    const where = sourceOfMachine(s.machine);
    const isOpen = s.liveness === "live_pty" && where;
    const short = isOpen ? openName(s, openNames[where], timeZone) : sessionLine(s, timeZone);
    const full = isOpen && !s.title ? short : sessionFullTitle(s, timeZone);
    return (
      <li key={s.id} className="ui-term-session-row">
        <span
          className={s.activity?.stalled ? "ui-dot-warning" : STATE_DOT[s.state]}
          aria-hidden="true"
        />
        <span className="min-w-0">
          {s.tab ? (
            <SessionTitleTip
              short={short}
              full={full}
              className="ui-term-session-title"
              onOpen={() => {
                if (ended) setNote(sessionFullTitle(s, timeZone));
                else {
                  onOpen(s);
                  setOpen(false);
                }
              }}
            />
          ) : (
            <span className="ui-term-session-title">{short}</span>
          )}
          <span className="ui-term-session-meta">
            {ended
              ? [
                  sessionPlaceLine(s),
                  status!.reason,
                  s.providerName ?? s.provider,
                  machineNameFor(names, s.machine),
                ]
                  .filter(Boolean)
                  .join(" · ")
              : [
                  s.activity?.stalled ? "Stalled" : SESSION_STATE_LABEL[s.state],
                  s.providerName ?? s.provider,
                  s.model && modelLabel(s.model),
                  machineNameFor(names, s.machine),
                  s.heavyLockSince
                    ? SESSION_KEEP_LINE["lock-held"]
                    : s.heavyLockWaitSince
                      ? SESSION_KEEP_LINE["lock-wait"]
                      : s.keptOpen
                        ? SESSION_KEEP_LINE[s.keptOpen]
                        : null,
                  s.memory
                    ? `Memory ${memoryGauge(s.memory)!.words}`
                    : s.memoryWarning
                      ? "Came near its memory limit"
                      : null,
                  s.effort,
                  s.temporaryFolder ? "Works in a temporary folder" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
          {s.activity?.stalled && s.activity.lastAction && (
            <span className="block truncate text-xs text-text-tertiary">
              Last action {s.activity.lastAction}
            </span>
          )}
          {/* Where it works, as `claude agents` shows: the folder, read from its end. */}
          {(s.folder || s.branch) && !ended && (
            <span className="ui-term-session-folder" title={s.folder ?? undefined}>
              {[s.folder && folderTail(s.folder), s.branch].filter(Boolean).join(" · ")}
            </span>
          )}
        </span>
        {!s.tab ? null : s.liveness === "live_pty" ? (
          <button
            type="button"
            className="ui-btn-xs"
            onClick={() => {
              onOpen(s);
              setOpen(false);
            }}
          >
            Open
          </button>
        ) : (
          <EarlierAction
            session={s}
            busy={busy === s.id}
            action={status?.action ?? "Resume"}
            name={short}
            className="ui-btn-secondary ui-term-session-resume"
            onResume={() => void resume(s)}
            onChanged={onChanged}
          />
        )}
      </li>
    );
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="ui-chip-toggle gap-1.5"
        aria-expanded={open}
        aria-controls="terminal-session-list"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={asking ? "ui-dot-warning" : "ui-dot-neutral"} aria-hidden="true" />
        {asking
          ? `${asking} asking you`
          : `${live.length} open${waiting.length ? ` · ${waiting.length} waiting` : ""}${resumable.length ? ` · ${resumable.length} to resume` : ""}${
              outside.length ? ` · ${outside.length} outside Loki` : ""
            }`}
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <section
          id="terminal-session-list"
          aria-label="Sessions"
          className="ui-menu ui-term-sessions"
        >
          {live.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">Open now</h2>
              <ul>{live.map(row)}</ul>
            </>
          )}
          {waiting.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">Waiting to start</h2>
              <ul>
                {waiting.map((s) => (
                  <WaitingStartRow
                    key={s.id}
                    session={s}
                    name={sessionLine(s, timeZone)}
                    classes={{
                      row: "ui-term-session-row",
                      title: "ui-term-session-title",
                      meta: "ui-term-session-meta",
                      action: "ui-btn-secondary ui-term-session-resume",
                    }}
                    onChanged={onChanged}
                  />
                ))}
              </ul>
            </>
          )}
          {resumable.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">Ended, can be resumed</h2>
              <ul>{resumable.map(row)}</ul>
            </>
          )}
          {outside.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">On your machines, started outside Loki</h2>
              <ul>{outside.map(row)}</ul>
              <p className="px-3 pt-1 text-xs text-text-tertiary">
                Listed as their AI tool reports them. They cannot be opened here yet.
              </p>
            </>
          )}
          {note && <p className="px-3 pt-2 text-xs text-text-secondary">{note}</p>}
        </section>
      )}
    </div>
  );
}
