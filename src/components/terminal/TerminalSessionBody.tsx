"use client";

import type { ComponentProps, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { SESSION_STATUS_WORDS } from "@/lib/terminal-session-status";
import { HomeTerminalOpening } from "./HomeTerminalBar";
import { ShellLockedPanel } from "./PlainShell";
import { TerminalLaunchPending, type useTerminalAttachment } from "./terminal-attachment";
import { TerminalEmpty } from "./TerminalEmpty";
import { TerminalSessionMiss } from "./TerminalSessionMiss";
import { isHomeTab } from "@/lib/home-terminal";
import { isShellTab } from "@/lib/shell-session";
import { startingRow } from "./starting-row";
import { sessionOfTab } from "./use-session-index";
import type { useTerminalSource } from "./use-terminal-source";
import type { useSessionStrip } from "./use-session-index";
import type { SessionIndexRow } from "@/lib/session-index-load";

type Attachment = ReturnType<typeof useTerminalAttachment>;
type NothingOpen = ComponentProps<typeof TerminalEmpty>["nothingOpen"];

export function TerminalSessionBody({
  termSource,
  attachment,
  agents,
  onStarted: launchStarted,
  initialTab,
  sessions,
  stripTabs,
  nothingOpen,
  children,
}: {
  termSource: ReturnType<typeof useTerminalSource>;
  attachment: Attachment;
  agents: NothingOpen["resume"]["agents"];
  onStarted: NothingOpen["resume"]["onStarted"];
  initialTab: string | null | undefined;
  sessions: readonly SessionIndexRow[];
  stripTabs: ReturnType<typeof useSessionStrip>["stripTabs"];
  nothingOpen: Omit<
    NothingOpen,
    "resume" | "plainShell" | "startable" | "open" | "onOpen" | "sessions"
  >;
  children: (tab: string, transport: NonNullable<Attachment["transport"]>) => ReactNode;
}) {
  const {
    source,
    sources,
    setSource,
    channel,
    tabs,
    loading,
    gatedMessage,
    offline,
    presence,
    context,
    fleetProject,
  } = termSource;
  const {
    cancelLaunch,
    front,
    homePending,
    plainShell,
    activeTab,
    waitingForLaunch,
    launchStatus,
    missingTab,
    idleProject,
    transport,
    setUserSelection,
    isShell,
  } = attachment;
  const { quiet } = nothingOpen;
  const shellLocked = isShell && plainShell.status !== null && !plainShell.status.unlocked;
  // The Resume rows' common half: the empty state lists every project, a
  // missed deep link only the one it named.
  const resume = {
    projects: (context?.launchable ?? []).filter(
      (project) =>
        !quiet || !(initialTab ?? fleetProject) || project.name === (initialTab ?? fleetProject),
    ),
    agents,
    defaultAgent: context?.agents.defaultAgent ?? null,
    channel,
    openTabs: tabs,
    onStarted: launchStarted,
  };
  // A miss while the builder is offline or gated is not a miss: "Start it,
  // and it opens here" is false when nothing can start. The empty state
  // below says the builder is down and offers the way forward (owner, on a
  // second computer, 2026-10-12: "classic dead end").
  if (waitingForLaunch)
    return (
      <TerminalLaunchPending
        launchStatus={launchStatus}
        commandId={waitingForLaunch.commandId}
        onBack={cancelLaunch}
        onRetry={cancelLaunch}
      />
    );
  // Nothing is on screen: a link to a project with no session, an idle
  // machine, or the page opened on no session (R134-13.17). One screen.
  const nothing = (
    <TerminalEmpty
      gatedMessage={gatedMessage}
      offline={offline}
      taskWaits={Boolean(idleProject)}
      presence={presence}
      scope={{ source, sources, onSourceChange: setSource }}
      nothingOpen={{
        ...nothingOpen,
        activeProject: idleProject?.name ?? nothingOpen.activeProject,
        resume,
        plainShell,
        startable: context?.startable ?? [],
        sessions,
        open: tabs
          .filter((tab) => !isHomeTab(tab) && !isShellTab(tab))
          .map((tab) => {
            const found = sessionOfTab(sessions, tab, source === "machine" ? "local" : source);
            return {
              session:
                found?.liveness === "live_pty"
                  ? found
                  : startingRow(source === "machine" ? "machine" : "cloud", tab),
              name: stripTabs.find((t) => t.id === tab)?.label ?? tab,
            };
          }),
        onOpen: setUserSelection,
      }}
    />
  );
  if (idleProject) return nothing;
  if (homePending) return <HomeTerminalOpening front={front} src={termSource} />;
  if (missingTab && !offline && !gatedMessage) {
    return (
      <TerminalSessionMiss
        resume={resume}
        requestedTab={missingTab}
        sessions={sessions}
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
        <Loader2 className="ui-spinner" />{" "}
        {source === "machine"
          ? EXECUTOR_COPY.terminal.thisComputerLoading
          : EXECUTOR_COPY.terminal.cloudLoading}
      </div>
    );
  }
  if (!activeTab) return nothing;
  // A source switch can briefly leave the previous source's selected tab in
  // state while the new source already has a different tab list. Rendering
  // TerminalView in that gap used to pass a null transport and crash on
  // `transport.key`. Keep the page usable and explain what is settling.
  if (!transport) {
    return (
      <div className="ui-empty-page">
        <Loader2 className="ui-spinner h-5 w-5" aria-hidden="true" />
        <p className="text-sm text-text-secondary">Opening the session…</p>
      </div>
    );
  }
  if (shellLocked) return <ShellLockedPanel shell={plainShell} />;
  return children(activeTab, transport);
}
