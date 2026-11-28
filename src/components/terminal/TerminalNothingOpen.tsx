"use client";

import type { ComponentProps } from "react";
import { SectionHeading } from "@/components/ui/section-heading";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { BrowserEntryRow, ScreenPane } from "@/components/screen/ScreenPane";
import { TERMINAL_SOURCES, type TerminalSource } from "@/config/terminal-modes";
import { TerminalResume } from "./TerminalResume";
import { ShellEntryRows } from "./PlainShell";
import type { PlainShellControl } from "./use-plain-shell";
import type { useTerminalView } from "./use-terminal-view";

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
}) {
  if (browser?.view === "browser") {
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
  const runsOn = TERMINAL_SOURCES.filter((s) => sources.includes(s.id));
  return (
    <div className="ui-term-nothing-open">
      {/* The fact first. The heading was "Pick up where you left off" over
          rows of project names, and the owner, looking at it after a restart
          had ended every session, could not tell whether anything was running
          (2026-11-11). */}
      <p className="ui-page-subtitle mb-0" role="status">
        Nothing is running right now. No agent is working on{" "}
        {source === "machine" ? "your computer" : "the cloud builder"}.
      </p>
      <SectionHeading
        title="Start one where you left off"
        right={
          runsOn.length > 1 ? (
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
      {!quiet && browser && <BrowserEntryRow onOpen={() => browser.setView("browser")} />}
    </div>
  );
}
