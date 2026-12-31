"use client";

import { reportedAgentFor } from "./terminal-agent";
import { useMachineNames } from "@/hooks/use-machine-names";
import { machineNameFor } from "@/lib/machine-name";
import { useEffect, useRef, useState } from "react";
import { TerminalSessionPane } from "./TerminalSessionPane";
import { TerminalSessionBody } from "./TerminalSessionBody";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { useTerminalFont } from "@/hooks/use-terminal-font";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useTerminalDeck } from "@/hooks/use-terminal-deck";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { fleetSurfaceHref } from "@/lib/fleet-context";
import { type PtyGeometry } from "@/lib/terminal-viewport";
import { TERMINAL_RAIL_QUERY, sourceOfMachine, type TerminalSource } from "@/config/terminal-modes";
import { TerminalLokiSheet, useTerminalExplain } from "./TerminalExplain";
import { TerminalSessionBar } from "./TerminalModeBar";
import { SessionComposer } from "./SessionComposer";
import { TerminalNewSessionSheet } from "./TerminalNewSessionSheet";
import { launchWhere, sessionLaunchProps } from "./session-launch";
import { TerminalSessionNotice } from "./TerminalSessionNotice";
import { TerminalWorkStatus, useSessionActivityLabel } from "./TerminalWorkStatus";
import { useSessionStatuses } from "./use-session-statuses";
import { TerminalMobileHeader } from "./TerminalMobileHeader";
import { useImmersiveChat } from "@/hooks/use-immersive-chat";
import { TerminalMobileDock } from "./TerminalMobileDock";
import { SessionDetails } from "./SessionDetails";
import { useSessionSeen } from "./SessionGoingOn";
import { SessionMemoryNotice } from "./SessionMemory";
import { SessionRanOut } from "./SessionRanOut";
import { SessionSignIn } from "./SessionSignIn";
import { sessionToolLine, sessionToolName, sessionWhereLine } from "@/lib/session-place";
import { TerminalLokiRailSlot } from "./TerminalLokiRailSlot";
import { agentName } from "./terminal-strip-tabs";
import { startedToolOf, useOpenNames, useSessionStrip } from "./use-session-index";
import { TerminalSessionList } from "./TerminalSessionList";
import { TerminalAgentTabs } from "./TerminalAgentTabs";
import { ProviderBanner } from "./ProviderStatus";
import { ShellBanner, ShellEntryRows, ShellKeys, ShellPinSheet } from "./PlainShell";
import { HomeTerminalBar } from "./HomeTerminalBar";
import { AdoptExternalBar } from "./AdoptExternalBar";
import { MobileDeviceStrip } from "./MobileDeviceStrip";
import { HOME_TAB } from "@/lib/home-terminal";
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";
import { ContinueInCloudBar } from "./ContinueInCloudBar";
import { useSessionContinue } from "./use-continue-in-cloud";
import { TerminalPaneActions } from "./TerminalPaneActions";
import { useScreenSuggestions } from "./use-screen-suggestions";
import { modelLabel } from "@/lib/claude-transcript";
import { TerminalActions } from "./TerminalActions";
import { useTerminalAttachment, useTerminalLiveState } from "./terminal-attachment";
import { useTerminalSource } from "./use-terminal-source";
import { useSessionAgent } from "./use-session-agent";
import { BrowserBeside, BrowserSessionBox, sessionLayout } from "./session-layout";
import { TerminalWideShell, machineStatuses } from "./TerminalWideShell";
import { useFixTarget } from "./use-fix-target";
import { ContinueHere } from "@/components/desk/ContinueHere";
import { useOnDesk } from "@/components/desk/use-on-desk";
import { useTerminalTabActions } from "./use-terminal-tab-actions";

import {
  agentSwitchBlocked,
  explainChipHidden,
  launchable,
  phoneHeader,
  ShellPage,
  terminalHonesty,
  TerminalPhoneSheets,
  Toolbar,
  toolbarHonesty,
  useRailOpen,
  type TerminalSurfaceProps,
} from "./TerminalSurfaceChrome";
import { useSessionLink } from "./use-session-link";

/** Shared terminal layout for cloud, local, and server shell sessions. */
export function TerminalSurface(props: TerminalSurfaceProps) {
  const {
    local,
    immersive = false,
    onToggleImmersive,
    initialTab,
    initialRunId = null,
    initialExplain = false,
    initialPrompt = null,
    onAddress,
    rail,
    quiet = false,
    toolbarExtra,
  } = props;
  const pinSource = props.initialSource === "cloud" && Boolean(props.initialProject);
  // A link that names one of the person's computers stays on that computer.
  // Without this, "Open terminal" on a computer opened the cloud's terminal
  // instead whenever the same tab was open there and not yet on the computer.
  const namesComputer = props.initialSource === "machine" && Boolean(props.initialMachineId);
  const termSource = useTerminalSource({ ...props, pinSource: pinSource || namesComputer });
  const {
    sources,
    source,
    setSource,
    channel,
    machineId,
    devices,
    activeDevice,
    tabs,
    gatedMessage,
    offline,
    presence,
    context,
    fleetProject,
    tabsBySource,
    contextBySource,
    sessions,
    refreshSessions,
  } = termSource;

  const attachment = useTerminalAttachment(termSource, initialTab);
  const {
    setUserSelection,
    startLaunch,
    front,
    home,
    homePending,
    plainShell,
    activeTab,
    isShell,
    isHome,
    rawTab,
    transport,
    sendKey,
    sendReported,
  } = attachment;
  const linked = attachment.picked || !initialTab;
  useSessionLink(linked && !rawTab ? activeTab : null, source, onAddress);
  const launchStarted = (tab: string, commandId?: string) => {
    startLaunch(tab, commandId);
    ta.setLaunchOpen(false);
    setFocusTerminal(true);
  };

  // Share font and stream status with the phone chrome.
  const font = useTerminalFont();
  const deck = useTerminalDeck();
  const keyboardInset = useKeyboardInset();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  useImmersiveChat(Boolean(activeTab) || source === "shell");
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [railOpen, setRailOpen] = useRailOpen(rail);
  // Below the rail breakpoint the toggle opens a sheet.
  const railFits = useMediaQuery(TERMINAL_RAIL_QUERY);
  const wide = railFits && !quiet;
  const explainer = useTerminalExplain(initialExplain, railFits && quiet, () => setRailOpen(true));
  const [focusRequest, setFocusRequest] = useState(0);
  const writeToSession = () => setFocusRequest((n) => n + 1);
  const [sessionDraft, setSessionDraft] = useState<{ text: string; nonce: number } | null>(() =>
    initialPrompt ? { text: initialPrompt, nonce: 1 } : null,
  );
  const [keysOpen, setKeysOpen] = useState(false);
  // Opening /terminal must not focus the live terminal. A click on a session
  // or a start is the person asking for that session.
  const [focusTerminal, setFocusTerminal] = useState(false);
  const canOpenShell = Boolean(plainShell.status?.allowed) && !gatedMessage && !offline;
  const shellLocked = isShell && plainShell.status !== null && !plainShell.status.unlocked;
  // The attached session's rendered screen, for the rail's AI summary.
  const readScreenRef = useRef<((rows: number) => string[]) | null>(null);
  const [geometry, setGeometry] = useState<PtyGeometry | null>(null);

  const honesty = toolbarHonesty(terminalHonesty({ source, gatedMessage, presence, tabs, local }));

  const { agents, tabContext, activeAgentId, termView } = useSessionAgent(
    context,
    activeTab,
    { channel, isShell: rawTab },
    startedToolOf(sessions, activeTab, source),
  );
  // Fall back per session without changing the saved view.
  const [noTranscript, setNoTranscript] = useState<ReadonlySet<string>>(() => new Set());
  const transcriptMissing = activeTab !== null && noTranscript.has(activeTab);
  const chatAvailable = termView.chatAvailable && !transcriptMissing && !rawTab;
  const terminalOnly = transcriptMissing || rawTab;
  const layout = sessionLayout(termView, terminalOnly, chatAvailable, railFits, wide);
  // `pane` is what the main column draws; `view` is what the switch says.
  const { view, bodyView: pane, browserBeside, switchViews, canSwitchView, setView } = layout;
  // The browser with no session beside it is the whole phone screen.
  const browserFills = !railFits && !activeTab && view === "browser";
  const [liveState, setLiveState] = useTerminalLiveState(`${channel}:${activeTab}:${pane}`);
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
  const stripIn = { sessions, source, tabs, context, activeTab, ...news };
  const { activeSession, stripTabs } = useSessionStrip({ ...stripIn, ...ta });

  const openNames = useOpenNames(sessions, tabsBySource, contextBySource);
  const machineNames = useMachineNames(); // each machine under its own name

  // A session on any device (laptop, always-on Hetzner server, Loki Cloud):
  // switch to that machine, then to its tab.
  const openSessionAt = (
    where: TerminalSource | null,
    tab: string | null,
    targetMachineId?: string | null,
  ) => {
    if (where && sources.includes(where)) {
      if (where !== source || (targetMachineId !== undefined && targetMachineId !== machineId)) {
        setSource(where, targetMachineId);
      }
    }
    if (tab) {
      setUserSelection(tab);
      setFocusTerminal(true);
    }
  };
  const scope = {
    source,
    // The other machine's own sessions, not the one picked on this machine.
    onSourceChange: (next: TerminalSource) => {
      setUserSelection(null);
      setSource(next);
    },
    sources,
    honesty,
    extra: (
      <>
        <TerminalSessionList
          sessions={sessions}
          openNames={openNames}
          onOpen={(s) => openSessionAt(sourceOfMachine(s.machine), s.tab)}
          onChanged={refreshSessions}
        />
        {toolbarExtra}
      </>
    ),
  };
  const sourceBar = <Toolbar {...scope} />;

  const activeStrip = stripTabs.find((t) => t.id === activeTab);
  const hs = { source, activeTab, rawTab, activeAgentId, liveState, tabContext };
  const {
    title: headerTitle,
    agentShown,
    state: headerState,
  } = phoneHeader(front, activeStrip?.label, hs);
  const activity = activeSession?.activity ?? null;
  const activityLabel = useSessionActivityLabel(activity, headerState);
  useSessionSeen(channel, rawTab ? null : activeTab);
  const sessionName = isHome ? "Home terminal" : headerTitle;
  useOnDesk(rawTab ? null : activeTab, source, view, sessionName);
  const fixTarget = useFixTarget(activeTab && sessionName, sendReported);
  const headerAgent =
    agentShown &&
    (sessionToolName(activeSession?.provider) ??
      agentName(activeStrip?.badge, context?.agents.agents, agentShown));
  // Tool, model and effort in the words its row uses (R35).
  const toolLine = activeSession?.provider ? sessionToolLine(activeSession) : headerAgent || null;
  const launchProps = sessionLaunchProps({
    context,
    agents,
    activeProject: props.initialProject ?? tabContext?.projectName ?? fleetProject,
    pinChannel: pinSource,
    channel,
    openTabs: tabs,
    reservedTabs: [
      ...tabs,
      ...sessions.map((s) => s.tab).filter((tab): tab is string => Boolean(tab)),
    ],
    currentTab: activeTab,
    select: setUserSelection,
    onStarted: launchStarted,
    where: launchWhere(sources, source, setSource, presence, machineNames),
  });
  useNewSessionShortcut(Boolean(launchProps), () => setNewSessionOpen(true));
  const cont = {
    termSource,
    setUserSelection,
    liveState,
    activeAgentId,
    rawTab,
    activeTab,
    offload: activeDevice?.offload ?? null,
  };
  const moveToCloud = useSessionContinue(cont);
  const canLaunch = launchable(launchProps, !gatedMessage && !offline);
  const explainInMore = explainChipHidden(!!(projectKey && activeTab), pane, keysOpen || immersive);
  const details =
    activeSession && !rawTab ? (
      <SessionDetails
        session={activeSession}
        tool={headerAgent || null}
        projectId={tabContext?.projectId ?? null}
        onKey={sendKey}
      />
    ) : null;
  const where = sessionWhereLine({
    tool: toolLine,
    machine: machineNameFor(machineNames, source),
    folder: activeSession?.folder ?? tabContext?.dir,
    branch: activeSession?.branch,
  });
  const mobileHeader = (
    <TerminalMobileHeader
      {...{ view, viewOptions: switchViews, activityLabel, extra: toolbarExtra }}
      title={headerTitle}
      agent={headerAgent}
      runsOn={toolLine}
      state={headerState}
      status={activeStrip?.status ?? null}
      builder={source === "shell" ? null : machineNameFor(machineNames, source)}
      sessionCount={source === "shell" ? 0 : stripTabs.length}
      backHref={fleetSurfaceHref("profile", projectKey ?? fleetProject)}
      onOpenSheet={() => setSheetOpen(true)}
      onOpenMore={() => setMoreOpen(true)}
      moreHasExplain={explainInMore}
      onViewChange={activeTab && canSwitchView ? setView : undefined}
    />
  );

  // New element per call — never reuse one descriptor in the split AND the sheet.
  const renderLokiRail = (presentation: "rail" | "sheet") =>
    projectKey ? (
      <TerminalLokiRailSlot
        {...{ presentation, channel, explainer }}
        readScreenRef={readScreenRef}
        project={projectKey}
        runId={initialRunId}
        tab={activeTab}
        ptyState={liveState}
        projectId={tabContext?.projectId ?? null}
        canSwitchAgent={!agentSwitchDisabledReason}
        onSwitchAgent={(id) => void ta.switchAgent(id)}
        setDraft={setSessionDraft}
        indexed={activeSession}
        agent={activeAgentId}
        onKey={activeTab ? sendKey : undefined}
      />
    ) : null;

  const railShown = Boolean(projectKey) && railOpen && railFits && !immersive && !wide;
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
      onContinueInCloud={moveToCloud.start}
    />
  );

  const sheet = (
    <TerminalPhoneSheets
      {...{ termSource, attachment, stripTabs, agents, activeAgentId, agentSwitchDisabledReason }}
      {...{ canLaunch, canOpenShell, immersive, onToggleImmersive, font, deck }}
      tabActions={ta}
      sessionSheet={sheetOpen}
      moreSheet={moreOpen}
      closeSessionSheet={() => setSheetOpen(false)}
      closeMoreSheet={() => setMoreOpen(false)}
      onNewSession={() => setNewSessionOpen(true)}
      onExplain={explainInMore ? explainer.ask : undefined}
      onContinueInCloud={moveToCloud.start}
      columns={geometry?.cols ?? null}
      details={details}
    />
  );

  // Keep the key deck above the phone keyboard.
  const rootStyle = keyboardInset ? { paddingBottom: keyboardInset } : undefined;

  if (source === "shell") {
    return <ShellPage bar={sourceBar} header={mobileHeader} sheet={sheet} style={rootStyle} />;
  }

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
  const sessionBar =
    activeTab && !rawTab ? (
      <TerminalSessionBar
        {...{ agents, view, viewOptions: switchViews, agentSwitch: !quiet }}
        activeAgentId={reportedAgentFor(tabContext?.liveAgents, activeAgentId)}
        onSwitchAgent={(id) => void ta.switchAgent(id)}
        switchingAgent={ta.switchingAgent}
        agentSwitchDisabledReason={agentSwitchDisabledReason}
        onViewChange={canSwitchView ? setView : undefined}
        model={activeSession?.model ? modelLabel(activeSession.model) : null}
        memory={activeSession?.memory}
      />
    ) : undefined;
  const column = (
    <div className="flex h-full min-h-0 flex-col gap-2" style={wide ? undefined : rootStyle}>
      {!wide && !browserFills && (
        <Toolbar
          onPhone={!activeTab && !quiet}
          {...(quiet ? { ...scope, sources: [], honesty: null, extra: undefined } : scope)}
          session={sessionBar}
        />
      )}
      {activeTab && <div className="md:hidden">{mobileHeader}</div>}
      {!wide && !quiet && !immersive && devices.length > 0 && (
        <MobileDeviceStrip
          devices={devices}
          activeSource={source}
          activeMachineId={machineId}
          onSelectDevice={(where, tab, nextMachineId) => openSessionAt(where, tab, nextMachineId)}
        />
      )}
      {toolbarExtra && activeTab && !rawTab && <ProviderBanner agentId={activeAgentId} />}
      {!wide && !quiet && !isHome && !homePending && (stripTabs.length > 0 || ta.launchOpen) && (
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
          launch={canLaunch ? launchProps : null}
          shellEntry={canOpenShell ? <ShellEntryRows shell={plainShell} /> : undefined}
          launchOpen={ta.launchOpen}
          setLaunchOpen={ta.setLaunchOpen}
          error={ta.actionError}
        />
      )}
      {!quiet && !browserFills && <ContinueHere onOpen={(s) => openSessionAt(s.source, s.tab)} />}
      <TerminalSessionAlerts
        {...{ news, stripTabs, activeTab, activity, activityLabel, headerState, sendReported }}
        {...{ activeSession, channel, machineId, moveToCloud, activeDevice, quiet, browserFills }}
        home={home}
        onOpenTab={setUserSelection}
        onFocusTerminal={() => setFocusTerminal(true)}
        onResumedInLoki={launchStarted}
        onOtherTool={launchProps ? () => setNewSessionOpen(true) : undefined}
        onCarriedOn={(nextTab, nextMachine) =>
          openSessionAt(nextMachine === "cloud" ? "cloud" : "machine", nextTab)
        }
      />
      {isShell && <ShellBanner channel={channel} shell={plainShell} />}
      {isHome && <HomeTerminalBar home={home} machineId={machineId} device={activeDevice} />}
      <div className="ui-term-split">
        <div className="ui-term-split-pty">
          <TerminalSessionBody
            termSource={termSource}
            attachment={attachment}
            agents={agents}
            onStarted={launchStarted}
            initialTab={initialTab}
            sessions={sessions}
            stripTabs={stripTabs}
            nothingOpen={{
              activeProject: initialTab ?? fleetProject,
              onAllProjects: launchProps && !quiet ? () => setNewSessionOpen(true) : undefined,
              quiet,
              browser: termView.browserAvailable ? termView : null,
              onResumed: refreshSessions,
            }}
          >
            {(tab, transport) => (
              <TerminalSessionPane
                {...{
                  pane,
                  tab,
                  transport,
                  channel,
                  activeAgentId,
                  headerAgent,
                  setLiveState,
                  sendReported,
                }}
                {...{ rawTab, writeToSession, immersive, font, setGeometry, paneActions }}
                focusTerminal={focusTerminal}
                waitingReason={activeSession?.needsPin ? "pin" : activeSession?.waitingReason}
                engineNotice={activeSession?.engineNotice}
                permission={activeSession?.permission ?? null}
                showTerminal={() => setView("terminal")}
                onExplain={projectKey ? explainer.ask : undefined}
                sessionDraft={sessionDraft}
                projectKey={projectKey}
                onTranscriptUnavailable={() =>
                  setNoTranscript((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)))
                }
                readScreenRef={readScreenRef}
                liveKeys={deck.liveKeys}
                stalledHint={
                  source === "machine"
                    ? EXECUTOR_COPY.terminal.thisComputerStalledHint
                    : EXECUTOR_COPY.terminal.cloudStalledHint
                }
                showChat={chatAvailable ? () => setView("chat") : undefined}
              />
            )}
          </TerminalSessionBody>
        </div>
        {/* Expanded means the session gets the whole screen — the rail is
            one click away again on the way out. */}
        {wide ? null : browserBeside ? (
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
        <TerminalActions
          readScreenRef={readScreenRef}
          {...{ agent: activeAgentId, onKey: sendKey }}
          permission={activeSession?.permission ?? null}
          model={activeSession?.model ? modelLabel(activeSession.model) : null}
        />
      )}

      {rawTab && !shellLocked && (
        <ShellKeys onKey={sendKey} open={keysOpen} onOpenChange={setKeysOpen} />
      )}
      {activeTab && pane === "browser" && <BrowserSessionBox tab={activeTab} {...sessionBox} />}
      {activeTab && pane === "terminal" && !rawTab && (
        <TerminalMobileDock
          {...{ onKey: sendKey, keysOpen, onKeysOpenChange: setKeysOpen, immersive }}
          session={{
            tab: activeTab,
            channel,
            agent: activeAgentId,
            onKey: sendReported,
            model: activeSession?.model ?? null,
            effort: activeSession?.effort ?? null,
            permission: activeSession?.permission ?? null,
          }}
          box={(tools) => (
            <SessionComposer
              tab={activeTab}
              {...sessionBox}
              suggestions={keysOpen ? [] : screenNext.steps.slice(0, 2)}
              offerFeedback={!keysOpen && screenNext.asksForFeedback}
              onExplain={projectKey && !keysOpen && !railShown ? explainer.ask : undefined}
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
      {explainer.sheetOpen && projectKey && (wide || !railShown) && (
        <TerminalLokiSheet onClose={() => explainer.setSheetOpen(false)}>
          {renderLokiRail("sheet")}
        </TerminalLokiSheet>
      )}
    </div>
  );
  return !wide ? (
    column
  ) : (
    <TerminalWideShell
      style={rootStyle}
      sidebar={{
        sessions,
        tabsBySource,
        openNames,
        sources,
        source,
        activeMachineId: machineId,
        devices,
        activeTab,
        status: machineStatuses(presence),
        onOpen: openSessionAt,
        onNew: launchProps ? () => setNewSessionOpen(true) : null,
        onResumed: refreshSessions,
      }}
      session={
        activeTab ? { title: sessionName, where, state: headerState, bar: sessionBar } : null
      }
      column={column}
      monitor={{
        details,
        transport,
        mirror: Boolean(activeTab) && pane === "chat",
        browserAsked: view === "browser",
        closeBrowser: termView.closeBrowser,
        font,
        fix: fixTarget,
      }}
    />
  );
}

function useNewSessionShortcut(enabled: boolean, onOpen: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() !== "n" || !enabled) return;
      event.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, onOpen]);
}

function TerminalSessionAlerts(props: {
  news: ReturnType<typeof useSessionStatuses>;
  stripTabs: ReturnType<typeof useSessionStrip>["stripTabs"];
  activeTab: string | null;
  activity: React.ComponentProps<typeof TerminalWorkStatus>["activity"] | null;
  activityLabel: React.ComponentProps<typeof TerminalWorkStatus>["label"];
  headerState: React.ComponentProps<typeof TerminalWorkStatus>["viewState"];
  sendReported: React.ComponentProps<typeof TerminalWorkStatus>["sendKey"];
  activeSession: ReturnType<typeof useSessionStrip>["activeSession"];
  channel: "cloud" | "local";
  machineId?: string | null;
  moveToCloud: ReturnType<typeof useSessionContinue>;
  activeDevice?: FleetDeviceSummary | null;
  quiet?: boolean;
  browserFills?: boolean;
  home: ReturnType<typeof useTerminalAttachment>["home"];
  onOpenTab: (tab: string) => void;
  onFocusTerminal: () => void;
  onResumedInLoki: (tab: string, commandId?: string) => void;
  onOtherTool?: () => void;
  onCarriedOn: (nextTab: string, nextMachine: "cloud" | "local") => void;
}) {
  const { news, stripTabs, activeTab, activity, activityLabel, headerState, sendReported } = props;
  const { activeSession, channel, machineId, moveToCloud, activeDevice, quiet, browserFills } =
    props;
  const { home, onOpenTab, onFocusTerminal, onResumedInLoki, onOtherTool, onCarriedOn } = props;
  return (
    <>
      {!quiet && !browserFills && activeDevice?.externalSessions?.length ? (
        <AdoptExternalBar
          deviceName={activeDevice.name}
          channel={channel}
          machineId={machineId}
          sessions={activeDevice.externalSessions}
          attachedZellij={home.state === "open" ? (home.zellijSession ?? null) : null}
          onAttachZellij={(zellijSession) => {
            home.openWith({ zellijSession });
            onOpenTab(HOME_TAB);
            onFocusTerminal();
          }}
          onResumedInLoki={onResumedInLoki}
          onFallbackLaunch={onOtherTool}
        />
      ) : null}
      <TerminalSessionNotice news={news} tabs={stripTabs} onOpen={onOpenTab} />
      {activeTab && activity && (
        <TerminalWorkStatus
          key={`${channel}:${activeTab}`}
          activity={activity}
          label={activityLabel}
          viewState={headerState}
          sendKey={sendReported}
        />
      )}
      <SessionMemoryNotice
        memory={activeSession?.memory}
        live={headerState === "live"}
        sendKey={sendReported}
      />
      <SessionSignIn session={activeSession} channel={channel} />
      <SessionRanOut session={activeSession} onOtherTool={onOtherTool} onCarriedOn={onCarriedOn} />
      <ContinueInCloudBar move={moveToCloud} />
    </>
  );
}
