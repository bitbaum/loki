"use client";

import { useMachineNames } from "@/hooks/use-machine-names";
import { machineNameFor } from "@/lib/machine-name";
import { useState, type ComponentProps } from "react";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/section-heading";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { BrowserEntryRow, ScreenPane } from "@/components/screen/ScreenPane";
import {
  TERMINAL_RAIL_QUERY,
  terminalSourcesNamed,
  type TerminalSource,
} from "@/config/terminal-modes";
import { useMediaQuery } from "@/hooks/use-media-query";
import { TerminalResume } from "./TerminalResume";
import { ShellEntryRows } from "./PlainShell";
import type { PlainShellControl } from "./use-plain-shell";
import type { useTerminalView } from "./use-terminal-view";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sessionEndReason } from "@/lib/session-end";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { resumeSession, sessionLine } from "./TerminalSessionList";
import { TerminalEarlierBoard } from "./TerminalEarlierBoard";
import { CarryOnButton } from "./CarryOnSheet";
import { TerminalTaskBox } from "./TerminalTaskBox";

/**
 * Allowed and connected, nothing open: what you had, one tap from each — not a
 * form that read as if it never existed. Then what needs no project: a plain
 * shell, and the builder's browser (which, chosen here, is shown on its own).
 *
 * One line and a row per project; where they run is a menu on the line, only
 * when there is a choice. It said "Nothing is open on the cloud builder. Pick
 * up where you left off:" over a boxed list, under a second header naming the
 * builder (owner, 2026-10-21).
 */
export function TerminalNothingOpen({
  source,
  sources,
  onSourceChange,
  resume,
  activeProject,
  onAllProjects,
  quiet,
  plainShell,
  browser,
  lastEnded = null,
  sessions = [],
  onResumed,
}: {
  source: TerminalSource;
  sources: TerminalSource[];
  onSourceChange: (source: TerminalSource) => void;
  resume: Omit<ComponentProps<typeof TerminalResume>, "activeProject" | "onAllProjects">;
  activeProject: string | null;
  onAllProjects?: () => void;
  quiet: boolean;
  plainShell: PlainShellControl;
  /** The view state, when the builder offers its browser here. */
  browser: ReturnType<typeof useTerminalView> | null;
  /** The project's last session, when it ended unexpectedly. */
  lastEnded?: SessionIndexRow | null;
  /** Ended sessions, for the wide Earlier board in the main pane. */
  sessions?: readonly SessionIndexRow[];
  onResumed?: () => void;
}) {
  const names = useMachineNames();
  const timeZone = useSessionTimeZone();
  const [resuming, setResuming] = useState(false);
  const [resumeNote, setResumeNote] = useState<string | null>(null);
  // Where there is room the page draws the browser in the column beside this
  // (sessionLayout's browserBeside): the list stays, and the row hides it.
  // Drawn here as well, a wide screen showed two browsers side by side (walk,
  // 6 Dec 2026).
  const wide = useMediaQuery(TERMINAL_RAIL_QUERY);
  const browserBeside = wide && browser?.view === "browser";
  const browserRow = !quiet && browser && (
    <BrowserEntryRow
      shown={browserBeside}
      onOpen={browserBeside ? browser.closeBrowser : () => browser.setView("browser")}
    />
  );
  if (browser?.view === "browser" && !browserBeside) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        <button
          type="button"
          className="ui-btn-ghost min-h-11 self-start"
          onClick={browser.closeBrowser}
        >
          ← Sessions
        </button>
        <ScreenPane />
      </div>
    );
  }
  const runsOn = terminalSourcesNamed(names).filter((s) => sources.includes(s.id));
  const where = machineNameFor(names, source === "machine" ? "machine" : "cloud");
  // A first visit: nothing to resume yet. The page said "Start one where you
  // left off" over an empty list — a heading with nothing under it. Say what
  // is missing and offer the one step that adds it.
  const firstStep =
    resume.projects.length === 0
      ? {
          line: "Add a project first. Its sessions open here.",
          label: "Add a project",
          href: "/projects",
        }
      : resume.agents.length === 0
        ? {
            line: "Sign in to an agent first, then start it on a project here.",
            label: "Sign in to an agent",
            href: "/settings#agent",
          }
        : null;
  if (firstStep) {
    return (
      <div className="ui-term-nothing-open">
        <p className="ui-page-subtitle mb-0" role="status">
          Nothing is running on {where}. {firstStep.line}
        </p>
        <Link href={firstStep.href} className="ui-btn-primary ui-term-cta mt-2 self-start">
          {firstStep.label}
        </Link>
        {!quiet && <ShellEntryRows shell={plainShell} heading="No project needed" />}
        {/* The browser needs no project either: a first visit could not reach it. */}
        {browserRow}
      </div>
    );
  }
  return (
    <div className="ui-term-nothing-open">
      {/* The fact first. The heading was "Pick up where you left off" over
          rows of project names, and the owner, looking at it after a restart
          had ended every session, could not tell whether anything was running
          (2026-11-11). */}
      <p className="ui-page-subtitle mb-0" role="status">
        {lastEnded?.ended
          ? sessionEndReason(lastEnded.ended, undefined, timeZone)
          : `Nothing is running on ${where} right now.`}
      </p>
      {activeProject && (
        <TerminalTaskBox key={activeProject} project={activeProject} onSent={onResumed} />
      )}
      {wide && onResumed && <TerminalEarlierBoard sessions={sessions} onResumed={onResumed} />}
      {lastEnded?.tab && (
        <>
          <button
            type="button"
            className="ui-btn-primary ui-term-cta mt-2 self-start"
            disabled={resuming || Boolean(lastEnded.resuming)}
            onClick={() => {
              setResuming(true);
              setResumeNote(null);
              void resumeSession(lastEnded).then((r) => {
                setResumeNote(r.note);
                setResuming(false);
                if (r.ok) onResumed?.();
              });
            }}
          >
            {resuming || lastEnded.resuming ? "Resuming" : "Resume"}{" "}
            {sessionLine(lastEnded, timeZone)}
          </button>
          <CarryOnButton
            tab={lastEnded.tab}
            name={sessionLine(lastEnded, timeZone)}
            onChanged={onResumed}
          />
          {(resumeNote ?? lastEnded.resuming?.line) && (
            <p className="text-xs text-text-secondary" role="status">
              {resumeNote ?? lastEnded.resuming?.line}
            </p>
          )}
        </>
      )}
      <SectionHeading
        title="Start one where you left off"
        right={
          // The toolbar above already switches where sessions run; the menu
          // is for the workbench (quiet), which has no toolbar switch.
          quiet && runsOn.length > 1 ? (
            <ChoiceMenu
              label="On"
              value={source}
              options={runsOn.map((s) => ({ value: s.id, label: s.label, hint: s.hint }))}
              onChange={onSourceChange}
            />
          ) : undefined
        }
      />
      <TerminalResume {...resume} activeProject={activeProject} onAllProjects={onAllProjects} />
      {!quiet && <ShellEntryRows shell={plainShell} heading="No project needed" />}
      {browserRow}
    </div>
  );
}
