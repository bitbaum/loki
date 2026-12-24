"use client";

import type { ReactNode } from "react";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { projectTitle } from "@/lib/project-display";
import { SessionComposer } from "./SessionComposer";

/**
 * Say what to change, and a session starts on it (R88): the same box a
 * running session has, so a draft, a screenshot and the microphone work the
 * same before there is one. Starting it is tab-inject's work.
 */
export function TerminalStartBox({
  project,
  channel,
  offline,
  choices,
  onSent,
}: {
  project: { name: string; agentPref: string | null };
  channel: BuilderChannel;
  offline: boolean;
  /** Which project, and where it runs. */
  choices?: ReactNode;
  onSent?: () => void;
}) {
  return (
    <section className="flex w-full min-w-0 flex-col gap-3">
      <div>
        <h2 className="text-balance text-xl font-medium text-text-primary">
          What would you like to change on {projectTitle({ name: project.name })}?
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          {offline
            ? "Your task will wait until its computer is connected."
            : "The session opens here when it starts."}
        </p>
      </div>
      <div className="ui-term-dock">
        <SessionComposer
          tab={project.name}
          project={project.name}
          channel={channel}
          live={false}
          agent={project.agentPref}
          onSent={onSent}
          onKey={async () => {
            throw new Error("No session is running yet. Send a task to start one.");
          }}
        />
      </div>
      {choices && <div className="flex flex-wrap items-center gap-2">{choices}</div>}
    </section>
  );
}
