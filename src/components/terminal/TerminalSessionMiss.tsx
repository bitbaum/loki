"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { Check, Loader2, SearchX, SquareTerminal } from "lucide-react";
import { TerminalResume } from "./TerminalResume";
import { projectTitle } from "@/lib/project-display";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { fleetSurfaceHref } from "@/lib/fleet-context";
import { useKickoffRunForTab, type KickoffRun } from "@/lib/kickoff-run";
import { KICKOFF_STEP_LABEL } from "@/lib/project-kickoff";
import { stoppedLaneSentence, type StoppedWhy } from "@/lib/agent-execution/box-watch";
import { sessionEndReason, type SessionEnd } from "@/lib/session-end";
import { unreachableLine } from "@/lib/session-list-display";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { CarryOnButton } from "./CarryOnSheet";
import { resumeSession } from "./resume-session";
import { folderTail } from "./session-names";
import { baseProjectKey } from "@/lib/run-tab";
import { taskTitle } from "@/lib/task-title";
import { isShellTab } from "@/lib/shell-session";
import { useState } from "react";

/**
 * What a ?tab= deep link that matched nothing gets instead of somebody else's
 * session.
 *
 * The old behaviour was a one-line warning above a live terminal already
 * attached to `tabs[0]`, with the mode bar underneath it still reading
 * "Keystrokes go straight to the session. Ctrl-C, arrows and paste all work."
 * Observed on a phone 2026-08-18: a Loki dispatch link for `orangecat` landed
 * on `sbb-lost-found` and said so in small orange text three rows above the
 * cursor. Everything the operator typed — including Ctrl-C — would have gone
 * into an unrelated agent's session.
 *
 * A miss is a decision point, not a notice. Nothing is attached until the
 * operator picks, and the alternatives are named rather than assumed.
 */
export function TerminalSessionMiss({
  requestedTab,
  openSessions = [],
  onOpenSession,
  resume,
  sessions = [],
}: {
  /** Every session Loki knows. One of them may say Loki stopped this tab
   *  itself (a frozen box, too much memory); the reason is said here, above
   *  the row that starts it again. Before 10 Dec 2026 a frozen session
   *  stayed "open" and a refresh attached to it again. */
  sessions?: readonly {
    tab: string | null;
    machine?: string;
    projectKey?: string;
    title?: string | null;
    folder?: string | null;
    liveness?: string;
    runId?: string | null;
    provider?: string | null;
    stopped?: StoppedWhy | null;
    /** How it ended, when the runner wrote that down (a crash too). */
    ended?: SessionEnd | null;
    unreachableSince?: string | null;
    branch?: string | null;
    /** "a1b2c3d fix: …", read from its folder. */
    lastCommit?: string | null;
  }[];
  /** What a Resume row needs (TerminalResume's props): this project's row is
   *  drawn when it can start here. The Sessions drawer sends a project that
   *  is not open to this screen, and "Start it from Loki" was one detour too
   *  many (2026-10-19). */
  resume?: Omit<ComponentProps<typeof TerminalResume>, "activeProject" | "onAllProjects">;
  requestedTab: string;
  /** The sessions that ARE open here. A computer shows them in the tab strip
   *  above; a phone has no strip, so they are listed under the miss there. */
  openSessions?: { id: string; label: string; detail?: string | null }[];
  onOpenSession?: (id: string) => void;
}) {
  // Someone who pressed "Make it happen" and came here to watch is not looking
  // for a session by name — they are asking "is it starting?". Answer that.
  const kickoff = useKickoffRunForTab(requestedTab);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeNote, setResumeNote] = useState<string | null>(null);
  const timeZone = useSessionTimeZone();
  if (kickoff && kickoff.dispatch !== "running") {
    return <KickoffInProgress run={kickoff} tab={requestedTab} />;
  }
  const match = sessions.find((r) => r.tab?.toLowerCase() === requestedTab.toLowerCase());
  const stopped = match?.stopped ?? null;
  // The record of its end says when, and whether the files were copied.
  const reason = match?.ended
    ? sessionEndReason(match.ended, undefined, timeZone)
    : stopped
      ? stoppedLaneSentence(stopped)
      : match?.unreachableSince
        ? unreachableLine(match.unreachableSince, undefined, timeZone)
        : null;
  const place: [string, string][] = match?.folder
    ? [
        ["Worktree", folderTail(match.folder)],
        ...(match.branch ? [["Branch", match.branch] as [string, string]] : []),
        ...(match.lastCommit ? [["Last commit", match.lastCommit] as [string, string]] : []),
      ]
    : [];
  const projectKey = baseProjectKey(requestedTab);
  // It works, and its machine has not listed it yet: nothing to start again.
  const starting = match?.liveness === "live_pty";
  const own = (resume?.projects ?? []).filter(
    (p) =>
      p.name.toLowerCase() === requestedTab.toLowerCase() ||
      p.name.toLowerCase() === projectKey.toLowerCase(),
  );
  const laneResume =
    !starting &&
    Boolean(match?.tab) &&
    (match?.liveness === "ended_resumable" || Boolean(stopped) || Boolean(match?.folder));
  const canResume = laneResume || (Boolean(resume) && own.length > 0);
  const shell = isShellTab(requestedTab);
  const name = shell
    ? "This shell"
    : match?.title
      ? taskTitle(match.title)
      : projectTitle({ name: requestedTab });
  const others =
    openSessions.length > 0 && onOpenSession ? (
      <Section title="Open now" className="md:hidden">
        <List>
          {openSessions.map((s) => (
            <ListRow
              key={s.id}
              onClick={() => onOpenSession(s.id)}
              icon={SquareTerminal}
              title={s.label}
              secondary={s.detail ?? undefined}
              chevron
            />
          ))}
        </List>
      </Section>
    ) : null;

  // One line, then the one row that opens it. It used to say "“substrata”
  // isn’t running on Cloud builder", offer "Look on Your computer" and
  // "Start “substrata” from Loki" — two buttons in the product's own
  // vocabulary for one wish (owner, 2026-10-21). Where else it might run is
  // the session sheet's "Where it runs"; a session open elsewhere is in the
  // list under this one.
  return (
    <div className="ui-term-miss">
      <p className="ui-term-miss-title">{starting ? name : `${name} isn’t open`}</p>
      {starting ? (
        <p className="ui-term-miss-body" role="status">
          It is working. Its screen opens here in a moment.
        </p>
      ) : null}
      {reason ? (
        <p className="ui-term-stopped" role="status">
          {reason}
        </p>
      ) : null}
      {place.length > 0 ? (
        <dl className="ui-term-miss-place">
          {place.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd title={label === "Worktree" ? (match?.folder ?? undefined) : value}>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {laneResume && match?.tab ? (
        <button
          type="button"
          className="ui-btn-secondary self-start"
          disabled={resumeBusy}
          onClick={() => {
            setResumeBusy(true);
            setResumeNote(null);
            void resumeSession({
              tab: match.tab,
              machine: match.machine,
              projectKey: match.projectKey ?? projectKey,
              title: match.title ?? null,
              folder: match.folder ?? null,
              runId: match.runId ?? null,
              provider: match.provider ?? null,
              stopped: match.stopped ?? null,
              ended: match.ended ?? null,
            }).then((r) => {
              setResumeNote(r.note);
              setResumeBusy(false);
            });
          }}
        >
          {resumeBusy ? "Resuming…" : "Continue here"}
        </button>
      ) : shell || starting ? null : canResume && resume ? (
        <TerminalResume {...resume} projects={own} />
      ) : (
        <Link
          href={`/loki?project=${encodeURIComponent(projectKey)}`}
          className="ui-btn-secondary self-start"
        >
          Ask Loki to start it
        </Link>
      )}
      {laneResume && match?.tab ? <CarryOnButton tab={match.tab} name={name} /> : null}
      {resumeNote && <p className="text-xs text-text-secondary">{resumeNote}</p>}
      {others}
    </div>
  );
}

/**
 * The Terminal slot while a project is still being set up (or waiting for a
 * builder): the same steps the project page shows, live, and where to go next.
 */
function KickoffInProgress({ run, tab }: { run: KickoffRun; tab: string }) {
  const current = run.steps.find((s) => s.state === "running");
  let title: string;
  let body: string;
  if (run.running) {
    title = `Setting up ${projectTitle({ name: tab })}`;
    body = current
      ? `${KICKOFF_STEP_LABEL[current.id]}… The agent's session opens here as soon as setup finishes.`
      : "The agent's session opens here as soon as setup finishes.";
  } else if (run.dispatch === "queued-offline") {
    title = "Waiting to start";
    body =
      "Setup is done and the work is saved. It starts here as soon as a computer to run it is connected.";
  } else {
    title = "The agent has not been started";
    body = run.interrupted
      ? "Loki restarted mid-setup. Everything done so far is saved — open the project to pick up where it left off."
      : "A setup step did not complete. The project page says which one and has Try again.";
  }

  return (
    <div className="ui-term-miss" aria-live="polite">
      {run.running ? (
        <Loader2 className="h-6 w-6 animate-spin text-text-secondary" aria-hidden="true" />
      ) : (
        <SearchX className="h-6 w-6 text-status-warning" aria-hidden="true" />
      )}
      <p className="ui-term-miss-title">{title}</p>
      <p className="ui-term-miss-body max-w-md">{body}</p>
      <ol className="mt-2 w-full max-w-xs space-y-1.5 text-left">
        {run.steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-xs">
            {s.state === "running" ? (
              <Loader2
                className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-text"
                aria-hidden="true"
              />
            ) : s.state === "done" ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-status-positive" aria-hidden="true" />
            ) : (
              <span
                className={`ui-dot mx-1 shrink-0 ${s.state === "failed" ? "ui-dot-negative" : "ui-dot-neutral"}`}
                aria-hidden="true"
              />
            )}
            <span className={s.state === "pending" ? "text-text-tertiary" : "text-text-secondary"}>
              {KICKOFF_STEP_LABEL[s.id]}
            </span>
          </li>
        ))}
      </ol>
      <div className="ui-term-miss-actions">
        <Link href={fleetSurfaceHref("profile", tab)} className="ui-btn-secondary">
          Open the project
        </Link>
        {run.dispatch === "queued-offline" && (
          <Link href="/download" className="ui-btn-secondary">
            Connect your computer
          </Link>
        )}
      </div>
    </div>
  );
}
