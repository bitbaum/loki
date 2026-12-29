"use client";

import { useEffect, useState } from "react";
import { Bot, Check, Cloud, Laptop, Plus, Server, SquareTerminal, X } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import type { AgentEntry } from "@/components/control/agent-switcher-popover";
import { terminalSourcesNamed, type TerminalSource } from "@/config/terminal-modes";
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";
import { HOME_TAB } from "@/lib/home-terminal";
import { useMachineNames } from "@/hooks/use-machine-names";
import { AGENT_SWITCH_COPY, RUNS_ON_COPY } from "@/config/terminal-copy";
import { badgeNames } from "./terminal-strip-tabs";
import { QueuedSessions } from "./QueuedSessions";
import {
  orderSessions,
  SESSION_STATUS_WORDS,
  type SessionStatus,
} from "@/lib/terminal-session-status";

export type SheetTab = {
  id: string;
  label: string;
  badge?: string;
  line?: string;
  status?: SessionStatus | null;
};

const SOURCE_ICON: Record<TerminalSource, typeof Cloud> = {
  cloud: Cloud,
  machine: Laptop,
  shell: SquareTerminal,
};

/** Colour only where acting on it helps (design reset rule 8): a session
 *  waiting on you. Finished, working and open are words. */
const STATUS_DOT: Partial<Record<SessionStatus, "warning">> = {
  "needs-you": "warning",
};

/**
 * Everything about WHICH session — what the session name in the phone header
 * opens: the sessions, a new one, where they run and which agent runs this one.
 *
 * A chat app names the conversation you are in and lists the rest one tap
 * behind its name; so does this. Three short lists of rows, a check on the
 * one in use, nothing to read: it was capital-letter section labels, a hint
 * sentence under every place it could run, a status chip, a paragraph about
 * relaunching the CLI and a Done button (owner, 2026-10-21). How the screen
 * LOOKS (text size, live keystrokes, full screen) and Loki's read of the run
 * are the header's "⋮" (TerminalMoreSheet), not here.
 */
export function TerminalSessionSheet({
  onClose,
  source,
  sources,
  onSourceChange,
  tabs,
  activeTab,
  onSelectTab,
  onCloseTab,
  onNewSession,
  onNewShell,
  agents,
  activeAgentId,
  onSwitchAgent,
  switchingAgent,
  agentSwitchDisabledReason,
  machineOffline = false,
  devices = [],
  activeMachineId = null,
  onOpenDeviceTerminal,
}: {
  onClose: () => void;
  source: TerminalSource;
  sources: TerminalSource[];
  onSourceChange: (source: TerminalSource, machineId?: string | null) => void;
  tabs?: SheetTab[];
  activeTab: string | null;
  onSelectTab?: (id: string) => void;
  /** Ends a session: its agent stops; work it saved stays in the project. */
  onCloseTab?: (id: string) => void;
  /** Opens the start-a-session sheet; omitted where nothing can start. */
  onNewSession?: () => void;
  /** Opens a plain shell on this builder; omitted for anyone it is not for. */
  onNewShell?: () => void;
  agents: AgentEntry[];
  activeAgentId: string | null;
  onSwitchAgent: (agentId: string) => void;
  switchingAgent: boolean;
  agentSwitchDisabledReason: string | null;
  /** The owner's own computer is known to be offline right now. */
  machineOffline?: boolean;
  /** Every computer and always-on server on the account. */
  devices?: readonly FleetDeviceSummary[];
  activeMachineId?: string | null;
  /** Opens that device's home terminal (with Zellij & tool switcher). */
  onOpenDeviceTerminal?: (
    where: "cloud" | "machine",
    tab: string,
    machineId: string | null,
  ) => void;
}) {
  // Closing stops a running agent, so the × arms first and a second tap
  // confirms — the strip's rule on desktop. It disarms on its own.
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  // Switching the agent stops the one running in this session, so it arms
  // and confirms like End: one curious tap on "Grok" replaced a running Claude
  // with no word that it would (audit, 2026-11-12).
  const [armedAgent, setArmedAgent] = useState<string | null>(null);
  useEffect(() => {
    if (!armedAgent) return;
    const t = setTimeout(() => setArmedAgent(null), 5000);
    return () => clearTimeout(t);
  }, [armedAgent]);
  const activeAgentLabel = agents.find((a) => a.id === activeAgentId)?.label ?? null;
  // What needs the person first; sessions that are merely open wait behind
  // one row (orderSessions).
  const [showQuiet, setShowQuiet] = useState(false);
  const ordered = orderSessions(tabs ?? [], activeTab);
  const listed = showQuiet ? [...ordered.first, ...ordered.quiet] : ordered.first;
  const sourceOptions = terminalSourcesNamed(useMachineNames()).filter((s) =>
    sources.includes(s.id),
  );
  const check = <Check className="h-5 w-5 text-text-primary" aria-label="In use" />;

  return (
    <Modal
      onClose={onClose}
      position="bottom-mobile"
      padded={false}
      size="md"
      className="ui-sheet"
      labelledBy="session-sheet-title"
    >
      <div className="ui-sheet-body">
        <h2 id="session-sheet-title" className="sr-only">
          Sessions
        </h2>
        {tabs && onSelectTab && (
          <Section title="Open now">
            <List>
              {listed.map((tab) => (
                <ListRow
                  key={tab.id}
                  icon={SquareTerminal}
                  title={tab.label}
                  // Every row reads "Agent · state", the agent by name: two of
                  // five rows had no state and the agent was its id ("claude").
                  // No status from the stream means nothing is happening there.
                  secondary={
                    tab.line ??
                    [badgeNames(tab.badge, agents), SESSION_STATUS_WORDS[tab.status ?? "idle"]]
                      .filter(Boolean)
                      .join(" · ")
                  }
                  status={tab.status ? STATUS_DOT[tab.status] : undefined}
                  onClick={() => {
                    onSelectTab(tab.id);
                    onClose();
                  }}
                  trailing={tab.id === activeTab ? check : undefined}
                  menu={
                    onCloseTab ? (
                      armed === tab.id ? (
                        <button
                          type="button"
                          className="ui-btn-danger min-h-11"
                          onClick={() => {
                            setArmed(null);
                            onCloseTab(tab.id);
                          }}
                        >
                          End it?
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ui-btn-icon min-h-11 min-w-11"
                          onClick={() => setArmed(tab.id)}
                          aria-label={`End ${tab.label}`}
                          title="End this session"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )
                    ) : undefined
                  }
                />
              ))}
              {!showQuiet && ordered.quiet.length > 0 && (
                <ListRow
                  icon={SquareTerminal}
                  title={`${ordered.quiet.length} more open sessions`}
                  secondary="Open, with nothing happening in them"
                  onClick={() => setShowQuiet(true)}
                />
              )}
              {onNewSession && (
                <ListRow
                  icon={Plus}
                  title="New session"
                  onClick={() => {
                    onClose();
                    onNewSession();
                  }}
                />
              )}
              {onNewShell && (
                <ListRow
                  icon={SquareTerminal}
                  title="Plain shell"
                  secondary="A command line on the server. No project, no agent."
                  label="Open a plain shell"
                  onClick={() => {
                    onClose();
                    onNewShell();
                  }}
                />
              )}
            </List>
            {tabs.length === 0 && !onNewSession && !onNewShell && (
              <p className="ui-sheet-empty">Nothing is open here yet.</p>
            )}
          </Section>
        )}

        <QueuedSessions />

        {devices.length > 0 ? (
          <Section title="Devices & Terminals">
            <List>
              {devices.map((d) => {
                const where: "cloud" | "machine" = d.channel === "cloud" ? "cloud" : "machine";
                const isCurrent =
                  where === source &&
                  (d.channel === "cloud" ||
                    (activeMachineId ? d.machineId === activeMachineId : !activeMachineId));
                const Icon = d.kind === "cloud" ? Cloud : d.kind === "server" ? Server : Laptop;
                const mem =
                  d.memFreeGb !== null && d.memTotalGb !== null ? `${d.memFreeGb} GB free` : null;
                const subtitle = [
                  d.online ? "Online" : "Offline",
                  d.kind === "server" ? "Always-on server" : null,
                  mem,
                  d.offload ? `Tight: ${d.offload.pressure.detail}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <ListRow
                    key={d.id}
                    icon={Icon}
                    title={d.name}
                    secondary={subtitle}
                    onClick={() => {
                      if (onOpenDeviceTerminal) {
                        onOpenDeviceTerminal(where, HOME_TAB, d.machineId);
                      } else {
                        onSourceChange(where, d.machineId);
                      }
                      onClose();
                    }}
                    trailing={isCurrent ? check : undefined}
                  />
                );
              })}
            </List>
          </Section>
        ) : (
          sourceOptions.length > 1 && (
            <Section title="Runs on">
              <List>
                {sourceOptions.map((option) => (
                  <ListRow
                    key={option.id}
                    icon={SOURCE_ICON[option.id]}
                    title={option.label}
                    secondary={
                      option.id === "machine" && machineOffline && source !== "machine"
                        ? RUNS_ON_COPY.machineOffline
                        : undefined
                    }
                    onClick={() => {
                      onSourceChange(option.id);
                      onClose();
                    }}
                    trailing={option.id === source ? check : undefined}
                  />
                ))}
              </List>
            </Section>
          )
        )}

        {activeTab && agents.length > 0 && (
          <Section title={AGENT_SWITCH_COPY.section}>
            <List>
              {agents.map((agent) => {
                const current = agent.id === activeAgentId;
                const isArmed = armedAgent === agent.id && !current;
                const blocked = Boolean(agentSwitchDisabledReason) || switchingAgent || current;
                return (
                  <ListRow
                    key={agent.id}
                    icon={Bot}
                    title={agent.label}
                    secondary={
                      current && agentSwitchDisabledReason
                        ? agentSwitchDisabledReason
                        : switchingAgent && !current
                          ? AGENT_SWITCH_COPY.switching
                          : isArmed
                            ? AGENT_SWITCH_COPY.confirm(agent.label, activeAgentLabel)
                            : undefined
                    }
                    onClick={blocked || isArmed ? undefined : () => setArmedAgent(agent.id)}
                    trailing={current ? check : undefined}
                    menu={
                      isArmed ? (
                        <button
                          type="button"
                          className="ui-btn-danger min-h-11"
                          onClick={() => {
                            setArmedAgent(null);
                            onSwitchAgent(agent.id);
                          }}
                        >
                          Switch
                        </button>
                      ) : undefined
                    }
                  />
                );
              })}
            </List>
          </Section>
        )}
      </div>
    </Modal>
  );
}
