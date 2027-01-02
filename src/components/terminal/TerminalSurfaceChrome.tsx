import { EXECUTOR_COPY } from "@/config/executor-copy";
import { AGENT_SWITCH_COPY } from "@/config/terminal-copy";
import { TERMINAL_RAIL_STORAGE_KEY, type TerminalSource } from "@/config/terminal-modes";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { deriveExecutorHonestyLabel } from "@/lib/executor-honesty";
import { HOME_TAB_LABEL } from "@/lib/home-terminal";
import { projectTitle } from "@/lib/project-display";
import { ShellWorkspace } from "./ShellWorkspace";
import type { TerminalLiveState } from "./TerminalMobileHeader";
import { TerminalSessionSheet } from "./TerminalSessionSheet";
import { TerminalMoreSheet } from "./TerminalMoreSheet";
import type { useTerminalAttachment } from "./terminal-attachment";
import type { useTerminalSource } from "./use-terminal-source";
import type { useTerminalTabActions } from "./use-terminal-tab-actions";
import { TerminalToolbar } from "./TerminalModeBar";
import { reportedAgentFor } from "./terminal-agent";

/**
 * The builder chip, scoped to THIS source. Using any-builder `runnerConnected`
 * on the cloud tab labelled a laptop-only online state as "Cloud builder
 * online", and the inverse (null while presence loads) as "Cloud builder
 * offline" while the box was shipping. Live tabs are the tie-break when
 * channels disagree with presence — same rule as useTerminalTabs.offline.
 * A private cloud is not an offline one: a new account read "Cloud builder
 * offline" beside "private for this account" (2026-10-12).
 */
export function terminalHonesty(input: {
  source: TerminalSource;
  gatedMessage: string | null;
  presence: BuilderPresenceSnapshot;
  tabs: string[];
  local: boolean;
}): ReturnType<typeof deriveExecutorHonestyLabel> {
  const { source, gatedMessage, presence, tabs, local } = input;
  if (source === "cloud" && gatedMessage) {
    return {
      kind: "needs-builder",
      label: EXECUTOR_COPY.builder.cloudPrivate,
      title: gatedMessage,
    };
  }
  if (presence.builderPresence == null && tabs.length === 0) return null;
  const channelOnline =
    source === "machine" ? presence.builderPresence?.local : presence.builderPresence?.cloud;
  const runnerConnected = channelOnline ?? tabs.length > 0;
  // This account's own private builder is off; the fleet's runner may well be
  // up, and "Loki Cloud offline" said otherwise (lib/cloud-builder-scope).
  if (source === "cloud" && !runnerConnected && presence.cloudScope === "private") {
    return {
      kind: "needs-builder",
      label: EXECUTOR_COPY.builder.ownCloudOffline,
      title: EXECUTOR_COPY.terminal.cloudPrivateOfflineHint,
    };
  }
  return deriveExecutorHonestyLabel(
    source === "machine"
      ? { runnerConnected, runtimeAvailable: false, scope: "machine" }
      : { runnerConnected, runtimeAvailable: local || presence.runtimeAvailable, scope: "cloud" },
  );
}

/**
 * A builder that is up is the normal case: nothing to say. "Loki Cloud
 * online" beside the sign-in chip's "Ready" said healthy twice and wrapped the
 * phone's toolbar onto a second line (walk, 2026-12-06).
 */
export function toolbarHonesty(
  honesty: ReturnType<typeof deriveExecutorHonestyLabel>,
): ReturnType<typeof deriveExecutorHonestyLabel> {
  return honesty?.kind === "builder-starting" ? null : honesty;
}

/** Why this session's agent cannot be switched, or null when it can. */
export function agentSwitchBlocked(
  tab: string | null,
  dir: string | null | undefined,
): string | null {
  if (!tab) return AGENT_SWITCH_COPY.noSession;
  return dir ? null : AGENT_SWITCH_COPY.noProject;
}

/**
 * "What's going on?" is a chip above the session box. The ⋮ sheet offers it
 * only while that chip is not on screen (raw terminal with the keys deck or
 * full screen up), so one screen never asks the same question twice.
 */
export function explainChipHidden(hasSession: boolean, view: string, boxCovered: boolean): boolean {
  return hasSession && view === "terminal" && boxCovered;
}

/** The server shell: its own PTYs, tabs and splits, in the same chrome. */
export function ShellPage({
  bar,
  header,
  sheet,
  style,
}: {
  bar: React.ReactNode;
  header: React.ReactNode;
  sheet: React.ReactNode;
  style: React.CSSProperties | undefined;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" style={style}>
      {bar}
      <div className="md:hidden">{header}</div>
      <div className="min-h-0 flex-1">
        <ShellWorkspace />
      </div>
      {sheet}
    </div>
  );
}

/**
 * While the home terminal is being opened the page is about IT: the header
 * must not name another session and say "connecting…" over a body that is
 * waiting for something else (owner's phone, 2026-12-07).
 */
export function phoneHeader(
  front: { homePending: boolean; phase: string | null },
  label: string | undefined,
  h: {
    source: TerminalSource;
    activeTab: string | null;
    rawTab: unknown;
    activeAgentId: string | null;
    liveState: TerminalLiveState;
    /** What the runner reports for the tab; the header names nothing else. */
    tabContext: { liveAgents?: readonly string[] } | null;
  },
): { title: string; agentShown: string | null; state: TerminalLiveState } {
  const shell = h.source === "shell";
  if (front.homePending && !shell) {
    const waiting = front.phase === "opening" || front.phase === "slow";
    return { title: HOME_TAB_LABEL, agentShown: null, state: waiting ? "connecting" : "stalled" };
  }
  const title = shell
    ? "Shell"
    : (label ?? (h.activeTab ? projectTitle({ name: h.activeTab }) : "Sessions"));
  const agentShown =
    shell || !h.activeTab || h.rawTab
      ? null
      : reportedAgentFor(h.tabContext?.liveAgents, h.activeAgentId);
  return { title, agentShown, state: !h.activeTab && !shell ? "idle" : h.liveState };
}

// Module-level so their identity is stable across renders — useLocalStorageState
// keeps them in effect dependency arrays.
const serializeRail = (open: boolean) => (open ? "1" : "0");
const deserializeRail = (raw: string) => raw !== "0";

/** Whether the rail is open, remembered where the page says. */
export function useRailOpen(rail: { storageKey: string; defaultOpen: boolean } | undefined) {
  return useLocalStorageState<boolean>(
    rail?.storageKey ?? TERMINAL_RAIL_STORAGE_KEY,
    rail?.defaultOpen ?? true,
    serializeRail,
    deserializeRail,
  );
}

/** Opens a session on any device: switches to its machine, then to its tab. */
export function sessionOpener(
  at: Pick<ReturnType<typeof useTerminalSource>, "sources" | "source" | "machineId" | "setSource">,
  openTab: (tab: string) => void,
) {
  return (where: TerminalSource | null, tab: string | null, machineId?: string | null) => {
    const moves = where !== at.source || (machineId !== undefined && machineId !== at.machineId);
    if (where && at.sources.includes(where) && moves) at.setSource(where, machineId);
    if (tab) openTab(tab);
  };
}

/**
 * "+" only where it can start something: a builder this account may use, that
 * is up, with a project and an agent to start. It opened an empty panel with
 * only a × in it on a gated builder (QA, 2026-12-06).
 */
export function launchable(
  launch: { projects: unknown[]; agents: unknown[] } | null,
  builderUsable: boolean,
): boolean {
  return Boolean(launch && launch.projects.length && launch.agents.length && builderUsable);
}

/**
 * The one line of chrome. From md up always; on a phone only while no session
 * is open — an open session has its own header row and sheet. With nothing
 * open a phone showed a sentence and nothing else: no Cloud / Your computer,
 * no sessions, no way to switch (QA, 2026-12-06).
 */
export function Toolbar({
  onPhone = false,
  ...props
}: React.ComponentProps<typeof TerminalToolbar> & { onPhone?: boolean }) {
  return (
    <div className={onPhone ? undefined : "hidden md:block"}>
      <TerminalToolbar {...props} />
    </div>
  );
}

export type TerminalSurfaceProps = {
  local: boolean;
  immersive?: boolean;
  /** Phone full-screen toggle — rendered inside the mobile control bar. */
  onToggleImmersive?: () => void;
  initialSource?: TerminalSource;
  initialProject?: string | null;
  /** Specific owned computer or Hetzner server UUID from `?machine=`. */
  initialMachineId?: string | null;
  /** Tab or project name from URL. When from ?project=, this is the project key
   *  that will be resolved to the actual tab name via context lookup. */
  initialTab?: string | null;
  /** Same orchestration run Feedback Watch is following (`?run=`). */
  initialRunId?: string | null;
  /** `?explain=1` — arrived from a "What's going on?" tap elsewhere: open
   *  Loki and answer it as soon as the session is on screen. */
  initialExplain?: boolean;
  /** The page this fills keeps its address on the open session. */
  onAddress?: (href: string) => void;
  /** `?q=` — put these words in the rail's composer, for the person to check
   *  and send. The widget's "Continue in Loki → Terminal" carries the thread. */
  initialPrompt?: string | null;
  /** Opens the New session dialog at once (`?new=1`, from Home). */
  initialNew?: boolean;
  /** Where the rail's open/closed choice is remembered, and what it is before
   *  the person chooses. The Sessions page keeps the default; the workbench
   *  (a half-width column beside Loki's own chat) remembers its own choice
   *  and starts closed, so the session has the columns. */
  rail?: { storageKey: string; defaultOpen: boolean };
  /** The workbench's shape: this project's session and its box, without
   *  the builder picker (which builder runs a project is a stored decision,
   *  lib/execution-access), the tab strip of other projects, or the shell
   *  rows. The view switch and the agent stay: they are how the robot is
   *  seen two ways. */
  quiet?: boolean;
  /** Page-level chips for the toolbar (who is signed in). */
  toolbarExtra?: React.ReactNode;
};

type SessionSheet = React.ComponentProps<typeof TerminalSessionSheet>;
type MoreSheet = React.ComponentProps<typeof TerminalMoreSheet>;

export function TerminalPhoneSheets({
  termSource,
  attachment,
  tabActions: ta,
  stripTabs,
  agents,
  activeAgentId,
  agentSwitchDisabledReason,
  sessionSheet,
  moreSheet,
  closeSessionSheet,
  closeMoreSheet,
  canLaunch,
  canOpenShell,
  onNewSession,
  onExplain,
  onContinueInCloud,
  immersive,
  onToggleImmersive,
  font,
  columns,
  deck,
  details,
}: {
  details: MoreSheet["details"];
  termSource: ReturnType<typeof useTerminalSource>;
  attachment: ReturnType<typeof useTerminalAttachment>;
  tabActions: ReturnType<typeof useTerminalTabActions>;
  stripTabs: SessionSheet["tabs"];
  agents: SessionSheet["agents"];
  activeAgentId: SessionSheet["activeAgentId"];
  agentSwitchDisabledReason: SessionSheet["agentSwitchDisabledReason"];
  sessionSheet: boolean;
  moreSheet: boolean;
  closeSessionSheet: () => void;
  closeMoreSheet: () => void;
  canLaunch: boolean;
  canOpenShell: boolean;
  onNewSession: () => void;
  onExplain: MoreSheet["onExplain"];
  onContinueInCloud: MoreSheet["onContinueInCloud"];
  immersive: boolean;
  onToggleImmersive: MoreSheet["onToggleImmersive"];
  font: MoreSheet["font"];
  columns: MoreSheet["columns"];
  deck: { liveKeys: boolean; setLiveKeys: MoreSheet["onLiveKeysChange"] };
}) {
  const { source, sources, setSource, presence, devices, machineId } = termSource;
  const { activeTab, setUserSelection, plainShell, rawTab } = attachment;
  if (sessionSheet)
    return (
      <TerminalSessionSheet
        onClose={closeSessionSheet}
        source={source}
        sources={sources}
        onSourceChange={(next, nextMachineId) => {
          setUserSelection(null);
          setSource(next, nextMachineId);
        }}
        devices={devices}
        activeMachineId={machineId}
        onOpenDeviceTerminal={(where, tab, nextMachineId) => {
          setSource(where, nextMachineId);
          setUserSelection(tab);
        }}
        tabs={source === "shell" ? undefined : stripTabs}
        activeTab={source === "shell" ? null : activeTab}
        onSelectTab={source === "shell" ? undefined : setUserSelection}
        onCloseTab={source === "shell" ? undefined : (id) => void ta.closeTab(id)}
        onNewSession={source !== "shell" && canLaunch ? onNewSession : undefined}
        onNewShell={source !== "shell" && canOpenShell ? plainShell.start : undefined}
        agents={rawTab ? [] : agents}
        activeAgentId={activeAgentId}
        onSwitchAgent={(id) => void ta.switchAgent(id)}
        switchingAgent={ta.switchingAgent}
        agentSwitchDisabledReason={agentSwitchDisabledReason}
        machineOffline={presence.builderPresence?.local === false}
      />
    );
  if (moreSheet)
    return (
      <TerminalMoreSheet
        onClose={closeMoreSheet}
        details={details}
        onExplain={onExplain}
        onContinueInCloud={onContinueInCloud}
        immersive={immersive}
        onToggleImmersive={onToggleImmersive}
        font={font}
        columns={columns}
        liveKeys={rawTab || deck.liveKeys}
        onLiveKeysChange={deck.setLiveKeys}
        liveKeysFixed={rawTab}
      />
    );
  return null;
}
