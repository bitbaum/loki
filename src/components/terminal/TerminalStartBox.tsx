"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { AUTO_CHOICE, sessionEngineOrder } from "@/lib/agents/launch-registry";
import { projectBlockedOn } from "@/lib/agents/launch-recommend";
import type { LaunchOptions } from "@/lib/agents/launch-options";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { projectTitle } from "@/lib/project-display";
import { draftEngine, type LaunchDraftState } from "./launch-draft";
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
  draft,
  onDraft,
}: {
  project: { name: string; agentPref: string | null };
  channel: BuilderChannel;
  offline: boolean;
  /** Which project, and where it runs. */
  choices?: ReactNode;
  onSent?: (tab: string) => void;
} & LaunchDraftState) {
  const [options, setOptions] = useState<LaunchOptions | null>(null);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (offline) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch(`/api/terminal/launch-options?channel=${channel}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = (await response.json()) as LaunchOptions;
        if (!Array.isArray(data.machines) || !Array.isArray(data.projects)) throw new Error();
        if (!controller.signal.aborted) {
          setOptions(data);
          setLoadError(false);
        }
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 15_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [channel, offline]);

  const machine = options?.machines.find((m) => m.id === channel);
  const tools = machine?.tools ?? [];
  const order = sessionEngineOrder(options?.engineOrder);
  const listed = order.flatMap((id) => tools.filter((t) => t.id === id));
  const { tool, model } = draftEngine(draft, tools, order);
  const blockedReason = offline
    ? null
    : loadError
      ? "Loki could not read the AI tools. It will check again."
      : (machine?.disabledReason ??
        (machine
          ? projectBlockedOn(
              options?.projects.find((p) => p.name === project.name),
              machine,
            )
          : null) ??
        (!tool?.startable || tool.left === 0
          ? (tool?.reason ??
            (options ? "No AI tool is ready on this machine." : "Reading AI tools…"))
          : null));
  return (
    <section className="flex w-full min-w-0 flex-col gap-3">
      <div>
        <h2 className="text-balance text-xl font-medium text-text-primary">
          What would you like to change on {projectTitle({ name: project.name })}?
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          {offline
            ? "Your task will wait until the builder connects."
            : "The session opens here when it starts."}
        </p>
      </div>
      <div className="ui-term-dock">
        <SessionComposer
          tab={project.name}
          project={project.name}
          channel={channel}
          live={false}
          agent={tool?.id ?? project.agentPref}
          agentLabel={tool?.label}
          start={{
            tool: offline ? null : (tool?.id ?? null),
            model: model === AUTO_CHOICE ? null : model,
            blockedReason,
            onStarted: onSent,
          }}
          onKey={async () => {
            throw new Error("No session is running yet. Send a task to start one.");
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {choices}
        {/* Every AI tool the dialog lists, the ones that cannot start with why. */}
        {listed.length > 0 && (
          <ChoiceMenu
            label="AI tool"
            value={tool?.id ?? ""}
            options={listed.map((t) => ({
              value: t.id,
              label: t.label,
              hint: t.reason,
              disabled: !t.startable,
            }))}
            onChange={(id) => onDraft({ tool: id, model: AUTO_CHOICE })}
          />
        )}
        {tool && tool.models.length > 0 && (
          <ChoiceMenu
            label="Model"
            value={model}
            options={[
              { value: AUTO_CHOICE, label: "Auto" },
              ...tool.models.map((id) => ({ value: id, label: tool.modelNames?.[id] ?? id })),
            ]}
            onChange={(id) => onDraft({ model: id })}
          />
        )}
      </div>
      {blockedReason && (
        <p className="ui-page-subtitle" role="status">
          {blockedReason}
          {machine?.online && !tool && (
            <>
              {" "}
              <Link className="ui-link-subtle" href="/settings#agent">
                Manage AI tools
              </Link>
            </>
          )}
        </p>
      )}
    </section>
  );
}
