"use client";

import { useState } from "react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Segmented } from "@/components/ui/segmented";
import { useFetch } from "@/hooks/use-fetch";
import { patchJson } from "@/lib/api/fetch";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import {
  DEFAULT_BUILDER_CHANNEL,
  HOSTED_BUILDER_PREF,
  type BuilderPref,
} from "@/lib/constants/statuses";
import { modelLabel } from "@/lib/claude-transcript";
import type { KnownMachine } from "@/lib/machines/identity";
import { SectionHeading } from "@/components/ui/section-heading";

const C = EXECUTOR_COPY.builder;

/**
 * Which of the person's own computers does this project's work (R915). Shown
 * only when there is a choice: more than one computer has reported. Shared by
 * the Inbox card's run setup and the project's Settings tab, so the two never
 * say different things.
 */
export function WhichComputer({
  userProjectId,
  initial,
  className,
  onChosen,
}: {
  userProjectId: string;
  /** The stored choice; may arrive after the first render. */
  initial: string | null | undefined;
  className?: string;
  /** Told of each choice, so a parent that hides and shows this keeps it. */
  onChosen?: (id: string | null) => void;
}) {
  const { data } = useFetch<{ known?: KnownMachine[] }>("/api/machines");
  const computers = (data?.known ?? []).filter((m) => !m.legacy);
  const [chosen, setChosen] = useState<{ id: string | null } | null>(null);
  const value = chosen ? chosen.id : (initial ?? null);
  if (computers.length < 2) return null;
  const choose = (id: string | null) => {
    setChosen({ id });
    onChosen?.(id);
    patchJson(`/api/user-projects/${userProjectId}`, { machinePref: id }).catch(() => {});
  };
  return (
    <div className={className} data-which-computer>
      <span className="ui-kicker shrink-0">{C.whichComputer}</span>
      <div className="min-w-0 flex-1">
        <Segmented
          label={C.whichComputer}
          options={[
            { id: "", label: C.anyComputer },
            ...computers.map((m) => ({
              id: m.id,
              label: `${m.name ?? m.id.slice(0, 8)}${m.online ? "" : ` (${C.computerOff})`}`,
            })),
          ]}
          value={value ?? ""}
          onChange={(id) => choose(id || null)}
        />
        {value && <p className="text-text-muted mt-2 max-w-prose text-xs">{C.whichComputerWhy}</p>}
      </div>
    </div>
  );
}

type AgentModels = { id: string; label: string; defaultModel: string; modelSuggestions: string[] };

/**
 * Which model this project's work starts on, for the AI tool it uses (R140.6).
 * Offers what the person's own computers reported; a stored model nobody
 * reports any more is still shown, so it can be seen and taken back.
 */
function WhichModel({
  userProjectId,
  agentPref,
  initial,
  className,
}: {
  userProjectId: string;
  agentPref: string | null;
  initial: string | null;
  className?: string;
}) {
  const { data } = useFetch<{ agents?: AgentModels[] }>("/api/agents");
  const [model, setModel] = useState(initial ?? "");
  const [failed, setFailed] = useState(false);
  const agent = data?.agents?.find((a) => a.id === (agentPref ?? "claude"));
  const names = [...new Set([...(agent?.modelSuggestions ?? []), model].filter(Boolean))];
  if (names.length === 0) return null;
  const choose = (next: string) => {
    const before = model;
    setModel(next);
    setFailed(false);
    patchJson(`/api/user-projects/${userProjectId}`, { modelPref: next || null }).catch(() => {
      setModel(before);
      setFailed(true);
    });
  };
  return (
    <div className={className} data-which-model>
      <span className="ui-kicker shrink-0">{C.model}</span>
      <div className="min-w-0 flex-1">
        <ChoiceMenu
          label={C.model}
          align="start"
          bare
          options={[
            { value: "", label: C.modelDefault },
            ...names.map((m) => ({ value: m, label: modelLabel(m) })),
          ]}
          value={model}
          onChange={choose}
        />
        {failed && (
          <p role="alert" className="text-text-muted mt-2 max-w-prose text-xs">
            {C.modelNotSaved}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Where this project's work runs, in the project's own Settings tab. The same
 * stored choice as the Inbox card's run setup, which a phone cannot open: the
 * phone Inbox has no project card.
 */
export function ProjectRunsOn({
  userProjectId,
  builderPref,
  machinePref,
  agentPref,
  modelPref,
}: {
  userProjectId: string;
  builderPref: string | null;
  machinePref: string | null;
  agentPref: string | null;
  modelPref: string | null;
}) {
  const [builder, setBuilder] = useState<string>(builderPref ?? DEFAULT_BUILDER_CHANNEL);
  const [machine, setMachine] = useState<string | null>(machinePref);
  // The hosted runner serves one account; it is shown only to a project
  // already on it, so nobody here picks a builder that never claims work.
  const options = [
    { id: "cloud", label: C.cloudChoice },
    { id: "local", label: C.localChoice },
    ...(builderPref === HOSTED_BUILDER_PREF
      ? [{ id: HOSTED_BUILDER_PREF, label: C.hostedChoice, means: C.hostedDetail }]
      : []),
  ];
  const choose = (id: string) => {
    setBuilder(id);
    const stored: BuilderPref | null = id === DEFAULT_BUILDER_CHANNEL ? null : (id as BuilderPref);
    patchJson(`/api/user-projects/${userProjectId}`, { builderPref: stored }).catch(() => {});
  };
  const row = "flex flex-col gap-3 sm:flex-row sm:items-center";
  return (
    <section
      className="ui-project-detail-block"
      aria-labelledby="project-runs-on-title"
      data-runs-on
    >
      <SectionHeading id="project-runs-on-title" title={C.whereTitle} />
      <div className="mt-4 space-y-4">
        <div className={row}>
          <span className="ui-kicker shrink-0">{C.runsOn}</span>
          <div className="min-w-0 flex-1">
            <Segmented label={C.runsOn} options={options} value={builder} onChange={choose} />
          </div>
        </div>
        {builder === "local" && (
          <WhichComputer
            userProjectId={userProjectId}
            initial={machine}
            onChosen={setMachine}
            className={row}
          />
        )}
        <WhichModel
          userProjectId={userProjectId}
          agentPref={agentPref}
          initial={modelPref}
          className={row}
        />
      </div>
    </section>
  );
}
