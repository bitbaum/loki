"use client";

import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import type { LaunchOptions } from "@/lib/agents/launch-options";
import { ORCHESTRATION_ADAPTER_IDS } from "@/lib/orchestration/contract";

/** The AI tool a PRD session starts on; null leaves it to Loki. */
export type PrdTool = { agent: string; channel: "cloud" | "local"; model: string | null } | null;

const RUNS = new Set<string>(ORCHESTRATION_ADAPTER_IDS);

/**
 * Which AI tool and model writes or builds (R47): Auto, or one that can start
 * now, with the models its own machine reported. One that is out of its limit,
 * signed out or turned off is listed with the reason and cannot be picked.
 */
export function PrdToolChoice({
  project,
  value,
  onChange,
  auto,
  disabled = false,
}: {
  project: string;
  value: PrdTool;
  onChange: (next: PrdTool) => void;
  /** What Auto means here. */
  auto: string;
  disabled?: boolean;
}) {
  const copy = PRD_COPY.tool;
  const { data, error } = useFetch<LaunchOptions>(
    `/api/terminal/launch-options?project=${encodeURIComponent(project)}`,
  );
  const known = (data?.machines ?? []).flatMap((m) =>
    m.tools.filter((t) => RUNS.has(t.id)).map((t) => ({ machine: m, tool: t })),
  );
  const offered = known.filter((k) => k.tool.startable && !k.machine.disabledReason);
  // Shown and not pickable, with the reason, so a missing tool explains itself.
  const cannot = known.filter((k) => !offered.includes(k) && k.tool.state !== "not_installed");
  const picked = value
    ? offered.find((k) => k.tool.id === value.agent && k.machine.id === value.channel)
    : undefined;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="ui-prd-kicker">{copy.label}</span>
        <select
          className="ui-input min-h-11 w-full"
          aria-label={copy.label}
          disabled={disabled}
          value={value ? `${value.channel}:${value.agent}` : ""}
          onChange={(e) => {
            const [channel, agent] = e.target.value.split(":");
            onChange(agent ? { agent, channel: channel as "cloud" | "local", model: null } : null);
          }}
        >
          <option value="">{copy.auto}</option>
          {offered.map(({ machine, tool }) => (
            <option key={`${machine.id}:${tool.id}`} value={`${machine.id}:${tool.id}`}>
              {tool.label} · {machine.name}
            </option>
          ))}
          {cannot.map(({ machine, tool }) => (
            <option key={`${machine.id}:${tool.id}`} disabled>
              {tool.label} · {machine.name}:{" "}
              {(machine.disabledReason ?? tool.reason).replace(/\.$/, "")}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <label className="flex flex-col gap-1">
          <span className="ui-prd-kicker">{copy.model}</span>
          <select
            className="ui-input min-h-11 w-full"
            aria-label={copy.model}
            disabled={disabled}
            value={value.model ?? ""}
            onChange={(e) => onChange({ ...value, model: e.target.value || null })}
          >
            <option value="">{copy.modelAuto}</option>
            {(picked?.tool.models ?? []).map((id) => {
              const name = picked?.tool.modelNames?.[id] ?? id;
              const news = picked?.tool.modelNews?.[id];
              return (
                <option key={id} value={id}>
                  {news ? `${name} · ${news}` : name}
                </option>
              );
            })}
          </select>
        </label>
      )}
      <p className="ui-prd-note">
        {[value ? copy.fresh : auto, error ? copy.unread : null].filter(Boolean).join(" ")}
      </p>
    </div>
  );
}
