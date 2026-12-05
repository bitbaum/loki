"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MonitorSmartphone } from "lucide-react";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { AGENT_SWITCH_COPY } from "@/config/terminal-copy";
import { deriveExecutorHonestyLabel } from "@/lib/executor-honesty";
import { useFetch } from "@/hooks/use-fetch";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { useTerminalInput } from "@/hooks/use-terminal-input";
import { useTerminalFont } from "@/hooks/use-terminal-font";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useTerminalDeck } from "@/hooks/use-terminal-deck";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { fleetSurfaceHref, rememberFleetProject } from "@/lib/fleet-context";
import { useFleetProject } from "@/hooks/use-fleet-project";
import { resolveTabAttachment, type PtyGeometry } from "@/lib/terminal-viewport";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { resolveTerminalSource } from "@/lib/terminal-deep-link";
import {
  TERMINAL_MODE_STORAGE_KEY,
  TERMINAL_RAIL_QUERY,
  TERMINAL_RAIL_STORAGE_KEY,
  TERMINAL_SOURCES,
  type TerminalSource,
} from "@/config/terminal-modes";
import type { TerminalContext } from "@/app/api/terminal/context/route";
import { TerminalView } from "./TerminalView";
import { TerminalLokiSheet, useTerminalExplain } from "./TerminalExplain";
import { TerminalSessionBar, TerminalToolbar } from "./TerminalModeBar";
import { SessionComposer } from "./SessionComposer";
import { TerminalIdleSession } from "./TerminalIdleSession";
import { idleProjectFor, resolveProjectToTab } from "@/lib/terminal-project-selection";
import { TerminalNewSessionSheet } from "./TerminalNewSessionSheet";
import { sessionLaunchProps } from "./session-launch";
import { TerminalSessionNotice } from "./TerminalSessionNotice";
import { useSessionStatuses } from "./use-session-statuses";
import { ShellWorkspace } from "./ShellWorkspace";
import { TerminalSessionMiss } from "./TerminalSessionMiss";
import { TerminalMobileHeader, type TerminalLiveState } from "./TerminalMobileHeader";
import { TerminalSessionSheet } from "./TerminalSessionSheet";
import { TerminalMoreSheet } from "./TerminalMoreSheet";
import { useImmersiveChat } from "@/hooks/use-immersive-chat";
import { TerminalMobileDock } from "./TerminalMobileDock";
import { TerminalLokiRailSlot } from "./TerminalLokiRailSlot";
import { buildStripTabs, agentName, type TabSession } from "./terminal-strip-tabs";
import { sessionOfTab, useSessionIndex } from "./use-session-index";
import { TerminalSessionList } from "./TerminalSessionList";
import { SESSION_STATUS_WORDS } from "@/lib/terminal-session-status";
import { TerminalAgentTabs } from "./TerminalAgentTabs";
import { runnerTransport } from "./terminal-transport";
import { usePlainShell } from "./use-plain-shell";
import {
  ShellBanner,
  ShellEntryRows,
  ShellKeys,
  ShellLockedPanel,
  ShellPinSheet,
} from "./PlainShell";
import { isShellTab } from "@/lib/shell-session";
import { HOME_TAB, isHomeTab } from "@/lib/home-terminal";
import { useHomeTerminal } from "./use-home-terminal";
import { HomeTerminalBar, HomeTerminalOpening } from "./HomeTerminalBar";
import { ClaudeChatView } from "./ClaudeChatView";
import { TerminalOfflineActions } from "./TerminalOfflineActions";
import { cloudBuilderState } from "@/lib/builder-way-forward";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import { TerminalPaneActions } from "./TerminalPaneActions";
import { EmptyState } from "@/components/ui/empty-state";
import { projectTitle } from "@/lib/project-display";
import { useScreenSuggestions } from "./use-screen-suggestions";
import { TerminalActions } from "./TerminalActions";
import { useTerminalTabs } from "./use-terminal-tabs";
import { useSessionAgent } from "./use-session-agent";
import { BrowserBeside, BrowserSessionBox, sessionLayout } from "./session-layout";
import { ScreenPane } from "@/components/screen/ScreenPane";
import { TerminalNothingOpen } from "./TerminalNothingOpen";
import { useTerminalTabActions } from "./use-terminal-tab-actions";

/** Per-source copy. Cloud and machine differ only in wording, so the strings
 *  stay in the copy SSOT and this map just selects between them. */
const COPY: Record<
  "cloud" | "machine",
  {
    loading: string;
    empty: string;
    emptyHint: string;
    offlineHint: string;
    stalledHint: string;
  }
> = {
  cloud: {
    loading: EXECUTOR_COPY.terminal.cloudLoading,
    empty: EXECUTOR_COPY.terminal.cloudEmpty,
    emptyHint: EXECUTOR_COPY.terminal.cloudEmptyHint,
    offlineHint: EXECUTOR_COPY.terminal.cloudOfflineHint,
    stalledHint: EXECUTOR_COPY.terminal.cloudStalledHint,
  },
  machine: {
    loading: EXECUTOR_COPY.terminal.thisComputerLoading,
    empty: EXECUTOR_COPY.terminal.thisComputerEmpty,
    emptyHint: EXECUTOR_COPY.terminal.thisComputerEmptyHint,
    offlineHint: EXECUTOR_COPY.terminal.thisComputerOfflineHint,
    stalledHint: EXECUTOR_COPY.terminal.thisComputerStalledHint,
  },
};

/**
 * The builder chip, scoped to THIS source. Using any-builder `runnerConnected`
 * on the cloud tab labelled a laptop-only online state as "Cloud builder
 * online", and the inverse (null while presence loads) as "Cloud builder
 * offline" while the box was shipping. Live tabs are the tie-break when
 * channels disagree with presence — same rule as useTerminalTabs.offline.
 * A private cloud is not an offline one: a new account read "Cloud builder
 * offline" beside "private for this account" (2026-10-12).
 */
function terminalHonesty(input: {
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
  // up, and "Cloud runner offline" said otherwise (lib/cloud-builder-scope).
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

/** Why this session's agent cannot be switched, or null when it can. */
function agentSwitchBlocked(tab: string | null, dir: string | null | undefined): string | null {
  if (!tab) return AGENT_SWITCH_COPY.noSession;
  return dir ? null : AGENT_SWITCH_COPY.noProject;
}

/**
 * "What's going on?" is a chip above the session box. The ⋮ sheet offers it
 * only while that chip is not on screen (raw terminal with the keys deck or
 * full screen up), so one screen never asks the same question twice.
 */
function explainChipHidden(hasSession: boolean, view: string, boxCovered: boolean): boolean {
  return hasSession && view === "terminal" && boxCovered;
}

const channelFor = (source: TerminalSource): BuilderChannel =>
  source === "machine" ? "local" : "cloud";

/**
 * The line under an empty terminal. The machine source's offline copy names
 * "here" — the device reading the page — which from a second computer is the
 * wrong computer. An account with the cloud builder is told the way that
 * works from anywhere instead.
 */
function emptyStateHint(input: {
  offline: boolean;
  source: TerminalSource;
  presence: BuilderPresenceSnapshot;
  tabHint: string | null;
}): string {
  const copy = COPY[input.source === "machine" ? "machine" : "cloud"];
  if (!input.offline) return input.tabHint ?? copy.emptyHint;
  if (input.source !== "machine") {
    // Whose builder is off: this account's own, or none it can see at all.
    if (input.presence.cloudScope === "private")
      return EXECUTOR_COPY.terminal.cloudPrivateOfflineHint;
    if (input.presence.cloudScope === "none") return EXECUTOR_COPY.terminal.cloudNotYoursHint;
    return copy.offlineHint;
  }
  const cloud = cloudBuilderState(
    input.presence.cloudBuilderAllowed,
    input.presence.builderPresence,
  );
  if (cloud === "online") return EXECUTOR_COPY.terminal.thisComputerOfflineCloudHint;
  if (cloud === "offline") return EXECUTOR_COPY.terminal.thisComputerOfflineCloudDownHint;
  return copy.offlineHint;
}

// The stored value once also held an input mode (Type / Prompt / Voice). There
// is one session box now; an old stored `input` is simply ignored.
type TerminalMode = { source: TerminalSource };

const DEFAULT_MODE: TerminalMode = { source: "cloud" };

// Module-level so their identity is stable across renders — useLocalStorageState
// keeps them in effect dependency arrays.
const serializeMode = (mode: TerminalMode) => JSON.stringify(mode);
const serializeRail = (open: boolean) => (open ? "1" : "0");
const deserializeRail = (raw: string) => raw !== "0";
const deserializeMode = (raw: string): TerminalMode => {
  try {
    const parsed = JSON.parse(raw) as Partial<TerminalMode>;
    return { source: parsed.source ?? DEFAULT_MODE.source };
  } catch {
    return DEFAULT_MODE;
  }
};

/**
 * The terminal — one shell, three substrates.
 *
 * The previous version of this file was a source toggle over two structurally
 * different UIs: a tabbed, splittable workspace (server-owned PTYs, reachable
 * only when RUNTIME_AVAILABLE=true, so never on the hosted app) and a sidebar
 * list of agent tabs beside a single read-mostly xterm. Switching source
 * changed the layout, the tab metaphor and the available actions all at once,
 * and neither half offered any way to change agent or to compose a task — those
 * lived on Control, acting on the same session from another page.
 *
 * Now the chrome is constant: tab strip, session bar, session, and ONE box
 * for the agent (SessionComposer) — the same box in the terminal view and the
 * conversation view. The source picks which transport fills the session.
 * Nothing about navigating changes when you switch.
 *
 * ── The phone ───────────────────────────────────────────────────────────────
 * Below `md` the same state drives a different chrome, because the desktop one
 * had failed on a phone in two ways at once.
 *
 * It was too big: title, subtitle, source strip, tab strip, source select,
 * session select, agent button, mode select, honesty chip, font stepper — 331px
 * of controls, measured, above a terminal left with four visible lines of an
 * eighty-column screen. All of it setup, none of it read while an agent works.
 * It is now one header row and a sheet behind it.
 *
 * And it was inert: a phone keyboard has no arrows, no Esc, no Tab and no Ctrl,
 * which are exactly the keys an agent's questions are answered with. You could
 * read "[✔] Also scan shell history · ◄ Mixed ► · Continue" and had no way to
 * say anything back. TerminalKeyDeck is that missing half of the keyboard, and
 * it is why this page is now something you can work in rather than watch.
 */
/** The Resume rows: every project, or — in the quiet shape — only this one. */
function resumeProjects<T extends { name: string }>(all: T[], only: string | null | false): T[] {
  return only ? all.filter((p) => p.name === only) : all;
}

/** The one line of chrome, from md up (a phone has its header and sheet). */
function Toolbar(props: React.ComponentProps<typeof TerminalToolbar>) {
  return (
    <div className="hidden md:block">
      <TerminalToolbar {...props} />
    </div>
  );
}

export function TerminalSurface({
  local,
  immersive = false,
  onToggleImmersive,
  initialSource,
  initialTab,
  initialRunId = null,
  initialExplain = false,
  initialPrompt = null,
  rail,
  quiet = false,
  toolbarExtra,
}: {
  local: boolean;
  immersive?: boolean;
  /** Phone full-screen toggle — rendered inside the mobile control bar. */
  onToggleImmersive?: () => void;
  initialSource?: TerminalSource;
  /** Tab or project name from URL. When from ?project=, this is the project key
   *  that will be resolved to the actual tab name via context lookup. */
  initialTab?: string | null;
  /** Same orchestration run Feedback Watch is following (`?run=`). */
  initialRunId?: string | null;
  /** `?explain=1` — arrived from a "What's going on?" tap elsewhere: open
   *  Loki and answer it as soon as the session is on screen. */
  initialExplain?: boolean;
  /** `?q=` — put these words in the rail's composer, for the person to check
   *  and send. The widget's "Continue in Loki → Terminal" carries the thread. */
  initialPrompt?: string | null;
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
}) {
  // "shell" — a Loki-owned bash PTY — is only offered where one can
  // actually be provisioned. On the hosted control plane it is absent rather
  // than present-and-broken.
  const sources: TerminalSource[] = local ? ["cloud", "machine", "shell"] : ["cloud", "machine"];

  const [mode, setMode] = useLocalStorageState<TerminalMode>(
    TERMINAL_MODE_STORAGE_KEY,
    DEFAULT_MODE,
    serializeMode,
    deserializeMode,
  );

  // Precedence: what the user just clicked > the deep link that opened the page
  // > the remembered mode. Reading the deep link on every render instead would
  // pin the source forever — arriving via ?source=cloud made the toggle inert,
  // because each click was immediately overruled by the unchanged URL.
  const [pickedSource, setPickedSource] = useState<TerminalSource | null>(null);

  // Auto-switch preparation: poll both sources to see which has the requested tab
  // A deep link that names a PROJECT can never mean the shell source.
  //
  // The shell is a plain Loki-owned bash PTY with no concept of project tabs —
  // `stripTabs` is not even passed when source === "shell". But the source here
  // fell back to `mode.source`, which is REMEMBERED IN LOCALSTORAGE, so anyone
  // who had once picked Shell got sent to a bash prompt by every "Watch" and
  // "Open terminal" link on Control. Measured 2026-09-13: dispatching to
  // truthseeker-tmp, clicking the "Watch" link on the resulting Queued banner
  // landed on an unrelated bash session showing a week-old panic message. The
  // agent was running the whole time; the page just opened somewhere else.
  //
  // An EXPLICIT ?source=shell is still honoured — that is the reader asking.
  // Only the remembered value is overridden, and only when a project was named.
  const desiredSourceFromUrl = resolveTerminalSource({
    fromUrl: initialSource,
    remembered: mode.source,
    projectRequested: Boolean(initialTab),
    available: sources,
  });
  const primarySource: TerminalSource = sources.includes(desiredSourceFromUrl)
    ? desiredSourceFromUrl
    : "cloud";
  const primaryChannel = channelFor(primarySource);
  const primaryTabs = useTerminalTabs(primaryChannel);

  // The project the operator is looking at, independent of whether a PTY is
  // attached. The empty state needs exactly this: `activeTab` is null there by
  // definition, so anything derived from it silently loses the scope that the
  // tab strip above is still showing.
  const fleetProject = useFleetProject();

  const otherSource: TerminalSource | null =
    primarySource === "machine" && sources.includes("cloud")
      ? "cloud"
      : primarySource === "cloud" && sources.includes("machine")
        ? "machine"
        : null;
  const otherChannel = otherSource ? channelFor(otherSource) : null;
  const otherSourceTabs = useTerminalTabs(otherChannel ?? primaryChannel);

  // Fetch context to map project names to tab names (must happen before resolving initialTab)
  const primaryContext = useFetch<TerminalContext>(
    `/api/terminal/context?channel=${primaryChannel}`,
    { intervalMs: 15000 },
  );
  const otherContext = useFetch<TerminalContext>(
    otherChannel ? `/api/terminal/context?channel=${otherChannel}` : null,
    { intervalMs: 15000 },
  );

  // Resolve initialTab on BOTH sources to determine auto-switch
  const resolvedOnPrimary = resolveProjectToTab(initialTab, primaryContext.data);
  const resolvedOnOther = resolveProjectToTab(initialTab, otherContext.data);

  // Auto-switch when: resolved tab not on primary source, but IS on other source
  const shouldUseOtherSource =
    resolvedOnPrimary &&
    !primaryTabs.loading &&
    !primaryTabs.tabs.some((t) => t.toLowerCase() === resolvedOnPrimary.toLowerCase()) &&
    otherSource &&
    !otherSourceTabs.loading &&
    otherSourceTabs.tabs.some((t) => t.toLowerCase() === (resolvedOnOther ?? "").toLowerCase());

  // Final source decision: user click > auto-switch > deep link > remembered mode
  const source: TerminalSource =
    pickedSource && sources.includes(pickedSource)
      ? pickedSource
      : shouldUseOtherSource
        ? otherSource!
        : primarySource;

  const channel = channelFor(source);
  const copy = COPY[source === "machine" ? "machine" : "cloud"];
  const { tabs, loading, gatedMessage, offline, presence } =
    source === primarySource ? primaryTabs : otherSourceTabs;

  // Use context for the active source
  const context = source === primarySource ? primaryContext.data : otherContext.data;

  // Final resolved tab for the active source
  const resolvedInitialTab = resolveProjectToTab(initialTab, context);

  const setSource = (next: TerminalSource) => {
    setPickedSource(next);
    setMode((m) => ({ ...m, source: next }));
  };

  // Separate user's manual selection from the deep-linked/resolved initial tab.
  // This way, selected automatically updates when resolvedInitialTab changes
  // (e.g., when context loads and maps "loki" → "Bitbaum"), without
  // needing an effect that triggers cascading renders.
  const [userSelection, setUserSelection] = useState<string | null>(null);
  // No project named: the page opens on the machine's home terminal (Claude
  // Code itself, lib/home-terminal). A project's own page (`quiet`) and a link
  // to a session keep what they name.
  const homeWanted =
    !quiet && !initialTab && source !== "shell" && !gatedMessage && !offline && !loading;
  const home = useHomeTerminal(channel, homeWanted);
  const homeOpen = tabs.some((t) => isHomeTab(t));
  const selected =
    userSelection ?? resolvedInitialTab ?? (homeWanted && homeOpen ? HOME_TAB : null);
  // Until the builder has opened it, nothing else is put in its place.
  const homePending =
    homeWanted &&
    !userSelection &&
    !homeOpen &&
    (home.state === "opening" || home.state === "open" || home.state === "failed");
  const plainShell = usePlainShell(channel, tabs, setUserSelection);
  // A ?tab= deep link that matched nothing must not quietly attach to whatever
  // else is running — see resolveTabAttachment for the incident this encodes.
  // But only show the miss UI after we've checked both sources (auto-switch above).
  // Use resolvedInitialTab (already mapped from project to tab) for all matching.
  const { activeTab, deepLinkMiss: rawDeepLinkMiss } = resolveTabAttachment({
    requestedTab: resolvedInitialTab,
    selected,
    tabs,
    loading,
  });
  // Auto-switching is already reflected in `source` and therefore in `tabs`.
  // Do not consult the statically named `otherSourceTabs` here: after a manual
  // source switch that hook can describe the CURRENT source, which suppressed
  // the miss state and left activeTab/transport null. That was the production
  // "Cannot read properties of null (reading 'key')" crash.
  const deepLinkMiss = Boolean(rawDeepLinkMiss && resolvedInitialTab);
  const idleProject = idleProjectFor({
    requested: initialTab,
    activeTab,
    loading,
    gatedMessage,
    shell: source === "shell",
    context,
  });

  // The terminal is one of the four project surfaces, so the tab you are
  // watching IS the fleet's active project — Control, Loki and the project
  // profile follow you here instead of resetting.
  const isShell = isShellTab(activeTab);
  // The home terminal is Claude Code itself, raw: its own keys (Left arrow for
  // its session list, Esc, Enter) must reach it as typed, so it gets no
  // prompt box, no conversation view and no side panel — like a shell.
  const isHome = isHomeTab(activeTab);
  const rawTab = isShell || isHome;
  useEffect(() => {
    if (activeTab && !rawTab) rememberFleetProject(activeTab);
  }, [activeTab, rawTab]);

  // One transport per attached session, shared by the view that renders it and
  // the key deck that writes into it. Both need the same PTY; making it here
  // rather than inline at the view keeps "which session am I typing into"
  // impossible to get wrong.
  const transport = useMemo(
    () =>
      activeTab
        ? runnerTransport(activeTab, channel, isShell ? plainShell.recheck : undefined)
        : null,
    [activeTab, channel, isShell, plainShell.recheck],
  );
  // Awaited chunk-by-chunk: /api/control/tab-inject-raw caps one write at 4000
  // bytes, and the composer will happily hand over a pasted paragraph. Sending
  // the pieces without awaiting would let them arrive out of order — the same
  // "echo" → "ehco" reordering TerminalView's own input buffer exists to stop.
  // Every write goes through ONE chain, so a long paste split into chunks can
  // never be overtaken by the Enter sent after it — and the caller can await
  // the moment the last byte has actually left.
  const sendKey = useTerminalInput(transport);
  // What the session box sends with: a failed write is reported, so the box
  // keeps the words instead of clearing them as if they had gone.
  const sendReported = useCallback((bytes: string) => sendKey(bytes, true), [sendKey]);

  // Phone chrome state. Font and stream status are owned here rather than
  // inside TerminalView because the controls that read them now live outside
  // it — the header shows the live dot, the sheet steps the font.
  const font = useTerminalFont();
  const deck = useTerminalDeck();
  const keyboardInset = useKeyboardInset();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // An open session owns the phone, as an open conversation does: the app's
  // top bar and bottom tabs step aside and the header's "back" leads out.
  useImmersiveChat(Boolean(activeTab) || source === "shell");
  // The phone's "+" (the desktop strip opens its own panel instead).
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  // The rail beside the session (lg+). Closing it hands its columns to the
  // terminal; the choice is remembered, like the source.
  const [railOpen, setRailOpen] = useLocalStorageState<boolean>(
    rail?.storageKey ?? TERMINAL_RAIL_STORAGE_KEY,
    rail?.defaultOpen ?? true,
    serializeRail,
    deserializeRail,
  );
  // Whether the rail can sit beside the session at this width at all. Below
  // it the rail is a sheet, and the toggle opens that instead.
  const railFits = useMediaQuery(TERMINAL_RAIL_QUERY);
  const explainer = useTerminalExplain(initialExplain, railFits, () => setRailOpen(true));
  const [liveState, setLiveState] = useState<TerminalLiveState>("connecting");
  // A press on the read-only screen means "let me write": the session box
  // takes the cursor. (Where keystrokes go live, the screen takes them itself.)
  const [focusRequest, setFocusRequest] = useState(0);
  const writeToSession = () => setFocusRequest((n) => n + 1);
  // Words for the session box that the person did not type: `?q=` on arrival,
  // or a step from Loki's summary. Checked and sent by them.
  const [sessionDraft, setSessionDraft] = useState<{ text: string; nonce: number } | null>(() =>
    initialPrompt ? { text: initialPrompt, nonce: 1 } : null,
  );
  const [keysOpen, setKeysOpen] = useState(false);
  const canOpenShell = Boolean(plainShell.status?.allowed) && !gatedMessage && !offline;
  const shellLocked = isShell && plainShell.status !== null && !plainShell.status.unlocked;
  // The attached session's rendered screen, for the rail's AI summary.
  const readScreenRef = useRef<((rows: number) => string[]) | null>(null);
  const [geometry, setGeometry] = useState<PtyGeometry | null>(null);

  const honesty = terminalHonesty({ source, gatedMessage, presence, tabs, local });

  const { agents, tabContext, activeAgentId, termView } = useSessionAgent(context, activeTab, {
    channel,
    rawTab,
  });
  // Sessions whose builder never sends the conversation: shown as the terminal
  // and offered no conversation toggle, without touching the saved preference
  // (the next session, on a newer runner, still opens as a conversation).
  const [noTranscript, setNoTranscript] = useState<ReadonlySet<string>>(() => new Set());
  const transcriptMissing = activeTab !== null && noTranscript.has(activeTab);
  const chatAvailable = termView.chatAvailable && !transcriptMissing && !rawTab;
  const layout = sessionLayout(termView, transcriptMissing || rawTab, chatAvailable, railFits);
  // `pane` is what the main column draws; `view` is what the switch says.
  const { view, bodyView: pane, browserBeside, switchViews, canSwitchView } = layout;
  // A shell has no project: no Loki rail, no fleet context, no screen read by a model.
  const projectKey = rawTab ? null : (tabContext?.projectName ?? activeTab ?? initialTab ?? null);
  const screenNext = useScreenSuggestions(
    readScreenRef,
    Boolean(activeTab) && pane === "terminal" && !rawTab,
    projectKey,
    false,
    activeAgentId,
  );

  const ta = useTerminalTabActions(channel, tabs.length, {
    tab: activeTab,
    dir: tabContext?.dir ?? null,
    activeAgentId,
  });
  const agentSwitchDisabledReason = agentSwitchBlocked(activeTab, tabContext?.dir);
  const news = useSessionStatuses(activeTab);
  // The one session index: titles and model on the tabs, the session list,
  // and the model chip all read the same rows.
  const index = useSessionIndex();
  const tabSessions = useMemo(() => {
    const out: Record<string, TabSession> = {};
    for (const s of index.sessions) {
      if (s.tab && s.machine === source) {
        out[s.tab.toLowerCase()] = { title: s.title, model: s.model, state: s.state };
      }
    }
    return out;
  }, [index.sessions, source]);
  const activeSession = sessionOfTab(index.sessions, activeTab, source);
  const stripTabs = useMemo(
    () =>
      buildStripTabs(tabs, context, activeTab, ta.aliases, ta.layout, news.statuses, tabSessions),
    [tabs, activeTab, context, ta.aliases, ta.layout, news.statuses, tabSessions],
  );

  // Where the sessions run, in the words the session sheet uses ("Cloud",
  // "Your computer") — never "Cloud builder" on a person's screen.
  const sourceLabel = TERMINAL_SOURCES.find((s) => s.id === source)?.label ?? "Cloud";

  // Constant across substrates: scope on top, then the tab strip, then the
  // controls that act on the selected tab.
  const scope = {
    source,
    onSourceChange: setSource,
    sources,
    honesty,
    extra: (
      <>
        <TerminalSessionList
          sessions={index.sessions}
          onOpen={(s) => {
            if (s.machine !== source && sources.includes(s.machine as TerminalSource)) {
              setSource(s.machine as TerminalSource);
            }
            if (s.tab) setUserSelection(s.tab);
          }}
          onChanged={index.refresh}
        />
        {toolbarExtra}
      </>
    ),
  };
  const sourceBar = <Toolbar {...scope} />;

  // The phone's one header row. What it names is what changes: which session,
  // what is running in it, whether it is alive. Everything else is one tap
  // behind it, in the sheet.
  const activeStrip = stripTabs.find((t) => t.id === activeTab);
  const headerTitle =
    source === "shell"
      ? "Shell"
      : (activeStrip?.label ?? (activeTab ? projectTitle({ name: activeTab }) : "Sessions"));
  const agentShown = source === "shell" || !activeTab || rawTab ? null : activeAgentId;
  const headerAgent =
    agentShown && agentName(activeStrip?.badge, context?.agents.agents, agentShown);
  const headerState: TerminalLiveState = !activeTab && source !== "shell" ? "idle" : liveState;
  const launchProps = sessionLaunchProps({
    context,
    agents,
    activeProject: tabContext?.projectName ?? fleetProject,
    channel,
    openTabs: tabs,
    currentTab: activeTab,
    select: setUserSelection,
  });
  const explainInMore = explainChipHidden(!!(projectKey && activeTab), pane, keysOpen || immersive);
  const mobileHeader = (
    <TerminalMobileHeader
      title={headerTitle}
      agent={headerAgent}
      state={headerState}
      status={activeStrip?.status ?? null}
      builder={source === "shell" ? null : sourceLabel}
      sessionCount={source === "shell" ? 0 : stripTabs.length}
      backHref={fleetSurfaceHref("control", projectKey ?? fleetProject)}
      onOpenSheet={() => setSheetOpen(true)}
      onOpenMore={() => setMoreOpen(true)}
      moreHasExplain={explainInMore}
      view={view}
      onViewChange={activeTab && canSwitchView ? termView.setView : undefined}
      viewOptions={switchViews}
    />
  );

  // New element per call — never reuse one descriptor in the split AND the sheet.
  const renderLokiRail = (presentation: "rail" | "sheet") =>
    projectKey ? (
      <TerminalLokiRailSlot
        presentation={presentation}
        project={projectKey}
        channel={channel}
        runId={initialRunId}
        tab={activeTab}
        ptyState={liveState}
        projectId={tabContext?.projectId ?? null}
        canSwitchAgent={!agentSwitchDisabledReason}
        onSwitchAgent={(id) => void ta.switchAgent(id)}
        readScreenRef={readScreenRef}
        explainer={explainer}
        setDraft={setSessionDraft}
        agent={activeAgentId}
        onKey={activeTab ? sendKey : undefined}
      />
    ) : null;

  // Pane controls, in the terminal's own status row (desktop). Where the rail
  // cannot sit beside the session (md–lg) the same button opens it as a sheet,
  // so the panel is one click away at every width instead of only on lg+.
  const railShown = Boolean(projectKey) && railOpen && railFits && !immersive;
  const toggleRail = () => {
    if (railFits) setRailOpen((open) => !open);
    else explainer.setSheetOpen(true);
  };
  const paneActions = (
    <TerminalPaneActions
      loki={
        projectKey ? { shown: railShown, pressable: railFits, onToggle: toggleRail } : undefined
      }
      immersive={immersive}
      onToggleImmersive={onToggleImmersive}
    />
  );

  const sheet = sheetOpen ? (
    <TerminalSessionSheet
      onClose={() => setSheetOpen(false)}
      source={source}
      sources={sources}
      onSourceChange={setSource}
      // The shell substrate owns its own tabs and splits, and runs no agent —
      // so it gets the source section and none of the per-session ones.
      // Passing the agent path's activeTab through would offer to switch the
      // agent in a session the shell is not showing.
      tabs={source === "shell" ? undefined : stripTabs}
      activeTab={source === "shell" ? null : activeTab}
      onSelectTab={source === "shell" ? undefined : setUserSelection}
      onCloseTab={source === "shell" ? undefined : (id) => void ta.closeTab(id)}
      onNewSession={
        source !== "shell" && launchProps && !gatedMessage && !offline
          ? () => setNewSessionOpen(true)
          : undefined
      }
      onNewShell={source !== "shell" && canOpenShell ? plainShell.start : undefined}
      agents={rawTab ? [] : agents}
      activeAgentId={activeAgentId}
      onSwitchAgent={(id) => void ta.switchAgent(id)}
      switchingAgent={ta.switchingAgent}
      agentSwitchDisabledReason={agentSwitchDisabledReason}
      machineOffline={presence.builderPresence?.local === false}
    />
  ) : moreOpen ? (
    <TerminalMoreSheet
      onClose={() => setMoreOpen(false)}
      onExplain={explainInMore ? explainer.ask : undefined}
      immersive={immersive}
      onToggleImmersive={onToggleImmersive}
      font={font}
      columns={geometry?.cols ?? null}
      liveKeys={rawTab || deck.liveKeys}
      onLiveKeysChange={deck.setLiveKeys}
      liveKeysFixed={rawTab}
    />
  ) : null;

  // Sit the chrome on top of the soft keyboard instead of under it. See
  // useKeyboardInset: the layout viewport does not shrink when the keyboard
  // opens, so without this the key deck is drawn behind the keys.
  const rootStyle = keyboardInset ? { paddingBottom: keyboardInset } : undefined;

  // ── Server shell ────────────────────────────────────────────────────────
  // Its own PTYs, its own tabs and splits — but rendered with the same chrome,
  // so the only thing that changes is what is inside the panes.
  if (source === "shell") {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2" style={rootStyle}>
        {sourceBar}
        <div className="md:hidden">{mobileHeader}</div>
        <div className="min-h-0 flex-1">
          <ShellWorkspace />
        </div>
        {sheet}
      </div>
    );
  }

  // ── Agent sessions ──────────────────────────────────────────────────────
  const body = () => {
    // The Resume rows' common half: the empty state lists every project, a
    // missed deep link only the one it named.
    const resume = {
      projects: resumeProjects(context?.launchable ?? [], quiet && (initialTab ?? fleetProject)),
      agents,
      defaultAgent: context?.agents.defaultAgent ?? null,
      channel,
      openTabs: tabs,
      onStarted: setUserSelection,
    };
    // A miss while the builder is offline or gated is not a miss: "Start it,
    // and it opens here" is false when nothing can start. The empty state
    // below says the builder is down and offers the way forward (owner, on a
    // second computer, 2026-10-12: "classic dead end").
    if (idleProject)
      return <TerminalIdleSession project={idleProject} channel={channel} offline={offline} />;
    if (homePending) return <HomeTerminalOpening home={home} onRetry={home.retry} />;
    if (deepLinkMiss && !offline && !gatedMessage) {
      return (
        <TerminalSessionMiss
          resume={resume}
          requestedTab={resolvedInitialTab!}
          openSessions={stripTabs.map((t) => ({
            id: t.id,
            label: t.label,
            detail: t.status ? SESSION_STATUS_WORDS[t.status] : null,
          }))}
          onOpenSession={setUserSelection}
        />
      );
    }
    if (loading && tabs.length === 0) {
      return (
        <div className="flex items-center gap-2 p-6 text-sm text-text-muted">
          <Loader2 className="ui-spinner" /> {copy.loading}
        </div>
      );
    }
    if (tabs.length === 0) {
      // Three honest states, in priority order: gated (this account may not use
      // this builder) → offline (allowed, nothing connected) → online-but-idle
      // (allowed and connected, just nothing running → offer the next step).
      // A deep link ?tab=X with nothing open lists X first among the Resume
      // rows (emptyStateProject), so it needs no sentence of its own.
      const hint = gatedMessage ?? emptyStateHint({ offline, source, presence, tabHint: null });
      // `initialTab` is the ATTACHED tab, which is null on exactly this
      // screen — nothing is running, that is why the empty state renders. Fall
      // back to the workspace project so these two buttons keep the scope the
      // Profile/Chat/Control/Terminal strip is showing directly above them.
      const emptyStateProject = initialTab ?? fleetProject;
      if (!gatedMessage && !offline) {
        return (
          <TerminalNothingOpen
            source={source}
            sources={sources}
            onSourceChange={setSource}
            resume={resume}
            activeProject={emptyStateProject}
            onAllProjects={launchProps && !quiet ? () => setNewSessionOpen(true) : undefined}
            quiet={quiet}
            plainShell={plainShell}
            browser={termView.browserAvailable ? termView : null}
          />
        );
      }
      return (
        // Gated or offline: the one sentence that says why, and the way on.
        <EmptyState
          icon={MonitorSmartphone}
          title={hint}
          size="lg"
          action={
            <TerminalOfflineActions source={source} presence={presence} onSwitch={setSource} />
          }
        />
      );
    }
    // A source switch can briefly leave the previous source's selected tab in
    // state while the new source already has a different tab list. Rendering
    // TerminalView in that gap used to pass a null transport and crash on
    // `transport.key`. Keep the page usable and explain what is settling.
    if (!activeTab || !transport) {
      return (
        <div className="ui-empty-page">
          <Loader2 className="ui-spinner h-5 w-5" aria-hidden="true" />
          <p className="text-sm text-text-secondary">Opening the session…</p>
        </div>
      );
    }
    if (shellLocked) return <ShellLockedPanel shell={plainShell} />;
    if (pane === "browser") return <ScreenPane />;
    if (pane === "chat") {
      return (
        <ClaudeChatView
          waitingReason={activeSession?.waitingReason ?? null}
          key={`chat:${channel}:${activeTab}`}
          tab={activeTab}
          channel={channel}
          onLive={setLiveState}
          onKey={sendReported}
          onShowTerminal={termView.showTerminal}
          onExplain={projectKey ? explainer.ask : undefined}
          draft={sessionDraft}
          project={projectKey}
          onUnavailable={() =>
            setNoTranscript((prev) => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)))
          }
        />
      );
    }
    return (
      <TerminalView
        key={`${channel}:${activeTab}`}
        transport={transport}
        fill
        // Live keystrokes (on by default on a computer, off on a phone, where
        // a soft keyboard fights a terminal canvas): pressing the screen gives
        // it the keyboard. Off, pressing it puts the cursor in the session box.
        interactive={rawTab || deck.liveKeys}
        // A shell wants raw input: the keyboard comes up with the screen.
        autoFocus={rawTab}
        onActivate={rawTab || deck.liveKeys ? undefined : writeToSession}
        compactChrome={immersive}
        stalledHint={copy.stalledHint}
        font={font}
        onLive={setLiveState}
        onGeometry={setGeometry}
        actions={paneActions}
        readScreenRef={readScreenRef}
        onShowChat={chatAvailable ? () => termView.setView("chat") : undefined}
      />
    );
  };

  const sessionBox = {
    channel,
    onKey: sendReported,
    live: liveState === "live",
    agent: activeAgentId,
    agentLabel: headerAgent ?? "the agent",
    project: projectKey,
    draft: sessionDraft,
    focusRequest,
  };
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" style={rootStyle}>
      {/* ONE line: where it runs, who is signed in, and — for the session you
          are in — its view and its agent. The workbench keeps the session's
          switches only (which builder runs a project is a stored decision). */}
      <Toolbar
        {...(quiet ? { ...scope, sources: [], honesty: null, extra: undefined } : scope)}
        session={
          activeTab && !rawTab ? (
            <TerminalSessionBar
              agents={agents}
              activeAgentId={activeAgentId}
              onSwitchAgent={(id) => void ta.switchAgent(id)}
              switchingAgent={ta.switchingAgent}
              agentSwitchDisabledReason={agentSwitchDisabledReason}
              view={view}
              onViewChange={canSwitchView ? termView.setView : undefined}
              viewOptions={switchViews}
              agentSwitch={!quiet}
              model={activeSession?.model ?? null}
            />
          ) : undefined
        }
      />
      {/* With nothing open the app's own top bar names the page, and the
          list below is the way in: a second header saying "Cloud runner ·
          4 sessions" over it was a second title (owner, 2026-10-21). */}
      {activeTab && <div className="md:hidden">{mobileHeader}</div>}
      {!quiet && !isHome && !homePending && (
        <TerminalAgentTabs
          tabs={stripTabs}
          activeTab={activeTab}
          onSelect={setUserSelection}
          layout={ta.layout}
          setLayout={ta.setLayout}
          onRename={(id, name) =>
            ta.rename(id, name, stripTabs.find((t) => t.id === id)?.original ?? id)
          }
          onClose={(id) => void ta.closeTab(id)}
          launch={launchProps}
          shellEntry={canOpenShell ? <ShellEntryRows shell={plainShell} /> : undefined}
          launchOpen={ta.launchOpen}
          setLaunchOpen={ta.setLaunchOpen}
          error={ta.actionError}
        />
      )}
      <TerminalSessionNotice news={news} tabs={stripTabs} onOpen={setUserSelection} />
      {isShell && <ShellBanner channel={channel} onLock={() => void plainShell.lock()} />}
      {isHome && <HomeTerminalBar home={home} />}
      <div className="ui-term-split">
        <div className="ui-term-split-pty">{body()}</div>
        {/* Expanded means the session gets the whole screen — the rail is
            one click away again on the way out. */}
        {browserBeside ? (
          <BrowserBeside />
        ) : (
          railShown && (
            <div className="ui-term-split-rail" aria-label="Loki comments and inject">
              {renderLokiRail("rail")}
            </div>
          )
        )}
      </div>

      {activeTab && pane === "terminal" && !rawTab && (
        <TerminalActions readScreenRef={readScreenRef} agent={activeAgentId} onKey={sendKey} />
      )}

      {rawTab && !shellLocked && (
        <ShellKeys onKey={sendKey} open={keysOpen} onOpenChange={setKeysOpen} />
      )}
      {/* ONE box for the agent, at every width — the same SessionComposer the
          conversation view shows. Microphone, screenshots and the prompt
          library are in it; "What's going on?" is the first chip above it;
          the keys a phone lacks are one button in its tool row. */}
      {activeTab && pane === "browser" && <BrowserSessionBox tab={activeTab} {...sessionBox} />}
      {activeTab && pane === "terminal" && !rawTab && (
        <TerminalMobileDock
          onKey={sendKey}
          keysOpen={keysOpen}
          onKeysOpenChange={setKeysOpen}
          immersive={immersive}
          session={{ tab: activeTab, channel, agent: activeAgentId, onKey: sendReported }}
          box={(tools) => (
            <SessionComposer
              tab={activeTab}
              {...sessionBox}
              // Keys open is a person driving the screen: the next-step row
              // steps aside so the terminal keeps its lines (it was three
              // rows tall under the deck, the chips and the box).
              // At most two, so the row stays one line above the box.
              suggestions={keysOpen ? [] : screenNext.steps.slice(0, 2)}
              offerFeedback={!keysOpen && screenNext.asksForFeedback}
              onExplain={projectKey && !keysOpen ? explainer.ask : undefined}
              density={immersive ? "compact" : "comfortable"}
              tools={tools}
              onOpenKeys={() => setKeysOpen(true)}
            />
          )}
        />
      )}

      {sheet}
      <ShellPinSheet shell={plainShell} />
      {newSessionOpen && launchProps && (
        <TerminalNewSessionSheet {...launchProps} onClose={() => setNewSessionOpen(false)} />
      )}
      {explainer.sheetOpen && projectKey && (
        <TerminalLokiSheet onClose={() => explainer.setSheetOpen(false)}>
          {renderLokiRail("sheet")}
        </TerminalLokiSheet>
      )}
    </div>
  );
}
