"use client";

import React from "react";
import { Bot } from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import { getAdapterLabel } from "@/config/control-intents";
import { timeAgo } from "@/lib/dates";
import type { ControlData } from "@/lib/control-types";

type AgentEntry = ControlData["agentRegistry"]["agents"][number];
type TabResult = { status: string; tab?: string; reason?: string; error?: string };

export function BrainConfigPanel({
  selectedAgent,
  switchableRegistry,
  model,
  hasPendingChange,
  savingAgent,
  selectedDefinition,
  lastTabResults,
  lastTabResultsAt,
  onAgentSelect,
  onModelChange,
  onSave,
  onRequestInstall,
  headerRight,
}: {
  selectedAgent: string;
  switchableRegistry: AgentEntry[];
  model: string;
  hasPendingChange: boolean;
  savingAgent: boolean;
  selectedDefinition: AgentEntry | null;
  lastTabResults: TabResult[];
  lastTabResultsAt: number | null;
  onAgentSelect: (agentId: string, defaultModel: string | undefined) => void;
  onModelChange: (value: string) => void;
  onSave: (applyToOpenTabs: boolean) => void;
  onRequestInstall?: (agentId: string) => void;
  headerRight?: React.ReactNode;
}) {
  const modelSuggestions = selectedDefinition?.modelSuggestions ?? [];
  // The free-text model box repeated the chip already selected ("sonnet"
  // under "sonnet opus haiku"): it opens on purpose, or when the model is
  // not one of the chips (2026-11-12).
  const [otherModel, setOtherModel] = React.useState(false);
  const showModelInput =
    otherModel || modelSuggestions.length === 0 || (!!model && !modelSuggestions.includes(model));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="ui-kicker">AI used for new work</p>
          <div className="flex items-center gap-1.5 text-text-primary">
            <Bot className="h-3.5 w-3.5 shrink-0 text-accent-text" />
            <span className="text-sm font-semibold">
              {selectedDefinition?.label ?? getAdapterLabel(selectedAgent)}
            </span>
            <span className="text-xs text-text-tertiary">
              · {model || selectedDefinition?.defaultModel || "Uses the tool's configured model"}
            </span>
          </div>
        </div>
        {headerRight && <div className="flex shrink-0 items-center gap-1.5">{headerRight}</div>}
      </div>

      <Segmented
        label="Agent"
        columns={switchableRegistry.length > 4 ? 3 : undefined}
        options={switchableRegistry.map((entry) => {
          const isAvailable = entry.available ?? true;
          return {
            id: entry.id,
            label: entry.label,
            disabled: !isAvailable,
            title: isAvailable
              ? `${entry.label} is available on the connected computer`
              : (entry.availabilityReason ?? `${entry.label} is not available`),
          };
        })}
        value={selectedAgent}
        onChange={(id) =>
          onAgentSelect(id, switchableRegistry.find((e) => e.id === id)?.defaultModel)
        }
      />
      {/* An agent this computer does not have is shown, greyed, in the grid
          above; the way to get it is one line under it, not a second button
          squeezed into its cell. */}
      {onRequestInstall && switchableRegistry.some((e) => !(e.available ?? true)) && (
        <div className="ui-filter-chip-row ui-scroll-fade-right items-center">
          <span className="text-xs text-text-tertiary">Not on your computer yet:</span>
          {switchableRegistry
            .filter((e) => !(e.available ?? true))
            .map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => onRequestInstall(e.id)}
                className="ui-btn-ghost ui-btn-xs"
                title={`Install ${e.label} — opens a terminal tab with the installer`}
              >
                Install {e.label}
              </button>
            ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-1.5">
          {selectedDefinition?.modelListUnavailable && (
            <p className="text-sm">
              Model list unavailable. The AI tool uses its configured model.
            </p>
          )}
          {/* Model suggestions come strictly from the registry for the selected agent.
              Chips are quick picks; the input allows any custom value (with datalist for convenience). */}
          <div className="ui-filter-chip-row ui-scroll-fade-right items-center">
            {modelSuggestions.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => onModelChange(option)}
                className={
                  model === option ? "ui-chip-toggle-compact-active" : "ui-chip-toggle-compact"
                }
              >
                {option}
              </button>
            ))}
            {!showModelInput && (
              <button
                type="button"
                onClick={() => setOtherModel(true)}
                className="ui-chip-toggle-compact"
              >
                Other model…
              </button>
            )}
          </div>
          {showModelInput && (
            <input
              list={`model-options-${selectedAgent}`}
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              className="ui-input min-w-0 text-sm py-1"
              aria-label="Model name"
              placeholder={selectedDefinition?.defaultModel ?? "Model name"}
            />
          )}
          <datalist id={`model-options-${selectedAgent}`}>
            {modelSuggestions.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        </div>

        {/* Save actions only appear when something changed. The "New project"
            button that used to fill this slot duplicated the header's "+ New"
            CTA in the least discoverable spot on the page (inside a collapsed
            accordion at the bottom) — removed 2026-08-13. */}
        {hasPendingChange && (
          <div className="flex flex-wrap items-start gap-2 lg:justify-end">
            <button
              onClick={() => onSave(false)}
              disabled={savingAgent}
              className="ui-btn-secondary"
            >
              Save
            </button>
            <button onClick={() => onSave(true)} disabled={savingAgent} className="ui-btn-primary">
              {savingAgent ? "…" : "Use it in running work too"}
            </button>
          </div>
        )}
      </div>

      {lastTabResults.length > 0 && (
        <div className="rounded-xl border border-border-subtle bg-surface-overlay px-3 py-1.5 text-micro text-text-tertiary">
          Last switch{lastTabResultsAt ? ` · ${timeAgo(lastTabResultsAt)}` : ""}:{" "}
          {lastTabResults.slice(0, 3).map((r, i) => (
            <span key={i}>
              {r.tab ? `${r.tab} ${r.status}` : r.status}
              {r.error ? ` (${r.error})` : ""}
              {i < Math.min(lastTabResults.length, 3) - 1 ? ", " : ""}
            </span>
          ))}
          {lastTabResults.some((r) => r.status === "queued") && (
            <span className="ml-1 text-text-muted">· takes effect within ~25s</span>
          )}
        </div>
      )}
    </div>
  );
}
