"use client";

import { useEffect, useState, type ComponentProps } from "react";
import Link from "next/link";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { SectionHeading } from "@/components/ui/section-heading";
import { BrowserEntryRow, ScreenPane } from "@/components/screen/ScreenPane";
import {
  TERMINAL_RAIL_QUERY,
  terminalSourcesNamed,
  type TerminalSource,
} from "@/config/terminal-modes";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useMediaQuery } from "@/hooks/use-media-query";
import { machineNameFor } from "@/lib/machine-name";
import { projectTitle } from "@/lib/project-display";
import { baseProjectKey } from "@/lib/run-tab";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { earlierForProject } from "@/lib/session-list-display";
import { startProject } from "@/lib/terminal-project-selection";
import { EarlierSessions } from "./EarlierSessions";
import { ShellEntryRows } from "./PlainShell";
import { SessionRow } from "./SessionRow";
import { TerminalResume } from "./TerminalResume";
import { TerminalStartBox } from "./TerminalStartBox";
import { WaitingStarts } from "./WaitingStarts";
import type { PlainShellControl } from "./use-plain-shell";
import type { useTerminalView } from "./use-terminal-view";

/** An open session, ready to draw: its row and the name its tab shows. */
export type OpenRow = { session: SessionIndexRow; name: string };

/**
 * The one screen for "no session is on screen" (R88): the box to say what to
 * change, then what is open, then what ended and can be resumed. It is what a
 * link to a project with nothing running shows, what an idle machine shows and
 * what the page shows before a session is picked; those were three screens
 * with three boxes.
 */
export function TerminalNothingOpen({
  source,
  sources,
  onSourceChange,
  resume,
  startable,
  offline = false,
  activeProject,
  onAllProjects,
  quiet,
  plainShell,
  browser,
  sessions = [],
  open = [],
  onOpen,
  onResumed,
}: {
  source: TerminalSource;
  sources: TerminalSource[];
  onSourceChange: (source: TerminalSource) => void;
  resume: Omit<ComponentProps<typeof TerminalResume>, "activeProject" | "onAllProjects">;
  /** Every project a task can start on. */
  startable: readonly { name: string; agentPref: string | null }[];
  /** Its builder is not connected: a task waits for it. */
  offline?: boolean;
  activeProject: string | null;
  onAllProjects?: () => void;
  quiet: boolean;
  plainShell: PlainShellControl;
  /** The view state, when the builder offers its browser here. */
  browser: ReturnType<typeof useTerminalView> | null;
  sessions?: readonly SessionIndexRow[];
  /** What is open here now, when nothing of it is on screen. */
  open?: readonly OpenRow[];
  onOpen: (tab: string) => void;
  onResumed: () => void;
}) {
  const names = useMachineNames();
  // Where there is room the page draws the browser in the column beside this
  // (sessionLayout's browserBeside): the list stays, and the row hides it.
  const wide = useMediaQuery(TERMINAL_RAIL_QUERY);
  const [picked, setPicked] = useState<string | null>(null);
  // A task was sent from here: its session comes on screen once it is open.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const started = sentTo && resume.openTabs?.find((t) => t.toLowerCase() === sentTo.toLowerCase());
  useEffect(() => {
    if (started) onOpen(started);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);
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

  const earlier = earlierForProject(sessions, null);
  const project = startProject({
    startable,
    wanted: [
      picked,
      activeProject && baseProjectKey(activeProject),
      earlier[0] && baseProjectKey(earlier[0].projectKey),
    ],
  });
  // A first visit: say what is missing and offer the one step that adds it.
  const firstStep = !project
    ? {
        line: "Add a project first. Its sessions open here.",
        label: "Add a project",
        href: "/projects",
      }
    : resume.agents.length === 0 && !offline
      ? {
          line: "Sign in to an AI tool first, then start it on a project here.",
          label: "Sign in to an AI tool",
          href: "/settings#agent",
        }
      : null;
  const runsOn = terminalSourcesNamed(names).filter((s) => sources.includes(s.id));
  // The wide page has every session in its sidebar; one list a screen.
  const listed = !wide || quiet;
  const projectEarlier = project ? earlierForProject(sessions, project.name) : [];

  return (
    <div className="ui-term-start">
      <div className="ui-term-start-body">
        {firstStep || !project ? (
          <>
            <p className="ui-page-subtitle mb-0" role="status">
              Nothing is running on {machineNameFor(names, source)}. {firstStep?.line}
            </p>
            {firstStep && (
              <Link href={firstStep.href} className="ui-btn-primary ui-term-cta self-center">
                {firstStep.label}
              </Link>
            )}
          </>
        ) : (
          <TerminalStartBox
            key={project.name}
            project={project}
            channel={resume.channel}
            offline={offline}
            onSent={() => setSentTo(project.name)}
            choices={
              <>
                {startable.length > 1 && (
                  <ChoiceMenu
                    label="Project"
                    align="start"
                    value={project.name}
                    options={startable.map((p) => ({
                      value: p.name,
                      label: projectTitle({ name: p.name }),
                    }))}
                    onChange={setPicked}
                  />
                )}
                {/* The toolbar above switches where sessions run; the workbench
                    (quiet) has no toolbar. */}
                {quiet && runsOn.length > 1 && (
                  <ChoiceMenu
                    label="On"
                    value={source}
                    options={runsOn.map((s) => ({ value: s.id, label: s.label, hint: s.hint }))}
                    onChange={onSourceChange}
                  />
                )}
                {onAllProjects && (
                  <button type="button" className="ui-btn-ghost min-h-11" onClick={onAllProjects}>
                    Choose tool and model
                  </button>
                )}
              </>
            }
          />
        )}
        {listed && open.length > 0 && (
          <section className="ui-term-sidebar-group w-full">
            <SectionHeading title="Open now" />
            <ul>
              {open.map((o) => (
                <SessionRow
                  key={o.session.id}
                  session={o.session}
                  name={o.name}
                  onOpen={() => o.session.tab && onOpen(o.session.tab)}
                />
              ))}
            </ul>
          </section>
        )}
        {listed && <WaitingStarts sessions={sessions} onChanged={onResumed} />}
        {listed && (
          <EarlierSessions
            sessions={sessions}
            project={project?.name ?? null}
            startWithProject={Boolean(activeProject)}
            onResumed={onResumed}
          />
        )}
        {/* A project worked on outside Loki has a conversation on the machine
            and no session here: its newest one is still one press away. */}
        {!firstStep && open.length === 0 && projectEarlier.length === 0 && !offline && (
          <TerminalResume
            {...resume}
            projects={resume.projects.filter((p) => p.name === project?.name)}
          />
        )}
        {!quiet && <ShellEntryRows shell={plainShell} heading="No project needed" />}
        {browserRow}
      </div>
    </div>
  );
}
