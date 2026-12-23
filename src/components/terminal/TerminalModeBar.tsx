"use client";

import type { SessionMemory } from "@/lib/session-memory";
import { MemoryGaugeBar } from "./SessionMemory";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  terminalSourcesNamed,
  type TerminalViewMode,
  type TerminalSource,
} from "@/config/terminal-modes";
import { AgentSwitcherPopover, type AgentEntry } from "@/components/control/agent-switcher-popover";
import { ExecutorHonestyChip } from "@/components/executor/ExecutorHonestyChip";
import type { ExecutorHonestyLabel } from "@/lib/executor-honesty";
import { TerminalViewSwitch, type ViewOptions } from "./TerminalViewSwitch";

/** One segmented control. Kept local — the chip classes it composes are
 *  already the design-system SSOT. */
function Segment<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string; hint: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          title={option.hint}
          aria-pressed={option.id === value}
          className={option.id === value ? "ui-chip-toggle-active" : "ui-chip-toggle"}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The Terminal's ONE line of chrome above the tabs.
 *
 * Left: where the sessions run, whether that builder is up, and anything the
 * page adds (the providers chip). Right: the switches that act on the session
 * you are in — its view and its agent.
 *
 * This was two rows (a "Sessions and direct starts" source bar, and a session
 * bar under the tab strip) below a page title and a five-row provider card:
 * about 300px of setup over a terminal left with six lines (owner,
 * 2026-12-05). Nothing here is read while an agent works, so it is one line
 * and the session gets the rest. The scope still reads left to right: where,
 * then which session (the strip below), then what to do with it.
 *
 * Agent switching is real and destructive — it quits the running CLI and
 * launches another — so it stays behind the same popover Control uses,
 * including its availability rules, rather than becoming a bare segment.
 */
export function TerminalToolbar({
  source,
  onSourceChange,
  sources,
  honesty,
  extra,
  session,
}: {
  source: TerminalSource;
  onSourceChange: (source: TerminalSource) => void;
  /** Which sources this deployment can actually offer. */
  sources: TerminalSource[];
  /** null when there is nothing worth saying — a healthy local runtime needs no
   *  chip, and the bar must not invent one. */
  honesty: ExecutorHonestyLabel | null;
  /** Page-level chips (who is signed in). */
  extra?: React.ReactNode;
  /** The selected session's switches (TerminalSessionBar); absent when no
   *  session is open. */
  session?: React.ReactNode;
}) {
  const sourceOptions = terminalSourcesNamed(useMachineNames()).filter((s) =>
    sources.includes(s.id),
  );
  const hasScope = sourceOptions.length > 1 || honesty || extra;
  if (!hasScope && !session) return null;

  return (
    <div className="ui-term-toolbar">
      <div className="ui-term-toolbar-scope">
        {sourceOptions.length > 1 && (
          <Segment
            options={sourceOptions}
            value={source}
            onChange={onSourceChange}
            label="Where the sessions run"
          />
        )}
        <ExecutorHonestyChip honesty={honesty} />
        {extra}
      </div>
      {session}
    </div>
  );
}

/**
 * The switches that act on the selected tab: its view, and its agent.
 */
export function TerminalSessionBar({
  agents,
  activeAgentId,
  onSwitchAgent,
  switchingAgent,
  agentSwitchDisabledReason,
  view,
  onViewChange,
  viewOptions,
  agentSwitch = true,
  model = null,
  memory,
}: {
  agents: AgentEntry[];
  activeAgentId: string | null;
  onSwitchAgent: (agentId: string) => void;
  switchingAgent: boolean;
  /** Non-null when switching cannot work right now — shown as the button title. */
  agentSwitchDisabledReason: string | null;
  view: TerminalViewMode;
  /** Omitted when there is nothing to switch between. */
  onViewChange?: (view: TerminalViewMode) => void;
  viewOptions?: ViewOptions;
  /** The agent's name and the menu that changes it. Off on the workbench,
   *  where the row is the view switch alone: the agent is named in the
   *  session's own chip, and changed from its box. */
  agentSwitch?: boolean;
  /** The model this session was started on, when known. Shown, not a
   *  control: it is set when a session starts, never by typing `/model`. */
  model?: string | null;
  /** What the session holds now, when its machine measures it. */
  memory?: SessionMemory | null;
}) {
  const [agentOpen, setAgentOpen] = useState(false);
  const activeAgent = agents.find((a) => a.id === activeAgentId);
  const agentLabel = activeAgent?.label ?? "Agent";
  const canSwitchAgent = agents.length > 0 && !agentSwitchDisabledReason;

  return (
    <div className="ui-term-toolbar-session">
      {/* The model is part of the agent's name ("Claude · Opus"), not a tag of
          its own beside it: one control, not three shapes in a row (G, 7 Dec). */}
      {model && !agentSwitch && (
        <span className="ui-tag ui-tag-neutral" title="The model this session was started on">
          {model}
        </span>
      )}
      <MemoryGaugeBar memory={memory} className="hidden lg:inline-flex" />
      {onViewChange && (
        <TerminalViewSwitch
          view={view}
          onViewChange={onViewChange}
          agentLabel={activeAgent?.label ?? null}
          {...viewOptions}
        />
      )}
      {agentSwitch && (
        <div className="relative">
          <button
            type="button"
            onClick={() => canSwitchAgent && setAgentOpen((open) => !open)}
            disabled={!canSwitchAgent || switchingAgent}
            title={agentSwitchDisabledReason ?? "Switch the agent running in this tab"}
            aria-haspopup="menu"
            aria-expanded={agentOpen}
            className={cn(
              "ui-chip-toggle inline-flex items-center gap-1",
              !canSwitchAgent && "cursor-not-allowed opacity-50",
            )}
          >
            {switchingAgent ? <Loader2 className="ui-spinner-sm" /> : null}
            {model ? `${agentLabel} · ${model}` : agentLabel}
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          </button>
          {agentOpen && (
            <AgentSwitcherPopover
              agents={agents}
              activeAgentId={activeAgentId ?? ""}
              onSwitch={(id) => {
                if (id) onSwitchAgent(id);
              }}
              onClose={() => setAgentOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}
