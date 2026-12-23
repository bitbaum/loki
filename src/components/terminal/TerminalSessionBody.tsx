"use client";

import type { ComponentProps, ReactNode } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { Loader2 } from "lucide-react";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { SESSION_STATUS_WORDS } from "@/lib/terminal-session-status";
import { HomeTerminalOpening } from "./HomeTerminalBar";
import { ShellLockedPanel } from "./PlainShell";
import { TerminalLaunchPending, type useTerminalAttachment } from "./terminal-attachment";
import { TerminalEmpty } from "./TerminalEmpty";
import { TerminalIdleSession } from "./TerminalIdleSession";
import { TerminalSessionMiss } from "./TerminalSessionMiss";
import { sessionLine } from "./TerminalSessionList";
import { STATE_DOT, STATE_WORD } from "./session-state";
import { earlierFolderLine } from "@/lib/session-list-display";
import { cn } from "@/lib/utils";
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
  nothingOpen: Omit<NothingOpen, "resume" | "plainShell">;
  children: (tab: string, transport: NonNullable<Attachment["transport"]>) => ReactNode;
}) {
  const { data: projectDirs } = useFetch<{
    projects?: { name: string; dirPath: string | null }[];
  }>("/api/agent/projects");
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
  if (idleProject)
    return <TerminalIdleSession project={idleProject} channel={channel} offline={offline} />;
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
  if (tabs.length === 0) {
    return (
      <TerminalEmpty
        gatedMessage={gatedMessage}
        offline={offline}
        presence={presence}
        scope={{ source, sources, onSourceChange: setSource }}
        nothingOpen={{
          ...nothingOpen,
          resume,
          plainShell,
          lastEnded: nothingOpen.lastEnded ?? null,
        }}
      />
    );
  }
  // Opening /terminal names no session (R134-13.17). Tabs may already be
  // listed; attaching none of them is the list, not a session still opening.
  if (!activeTab) {
    const placeOf = (tab: string) => {
      const fromSession = sessions.find(
        (s) =>
          s.folder &&
          (s.tab?.toLowerCase() === tab.toLowerCase() ||
            s.projectKey.toLowerCase() === tab.toLowerCase()),
      );
      if (fromSession) return fromSession;
      const project = projectDirs?.projects?.find(
        (p) => p.name.toLowerCase() === tab.toLowerCase(),
      );
      return project?.dirPath
        ? { title: null, folder: project.dirPath, branch: null as string | null }
        : null;
    };
    const open = sessions.filter(
      (s) => s.tab && tabs.some((tab) => tab.toLowerCase() === s.tab!.toLowerCase()),
    );
    const named = (
      tab: string,
      title: string | null,
      folder: string | null,
      branch: string | null,
    ) =>
      sessionLine({
        projectKey: tab,
        title,
        folder,
        branch,
      });
    const pick =
      open.length > 0
        ? open.map((s) => ({
            id: s.tab!,
            title: sessionLine(s),
            meta: [STATE_WORD[s.state], s.folder ? earlierFolderLine(s.folder) : null, s.branch]
              .filter(Boolean)
              .join(" · "),
            state: s.state,
          }))
        : tabs.map((tab) => {
            const place = placeOf(tab);
            return {
              id: tab,
              title: named(tab, place?.title ?? null, place?.folder ?? null, place?.branch ?? null),
              meta: [
                "Starting",
                place?.folder ? earlierFolderLine(place.folder) : null,
                place?.branch,
              ]
                .filter(Boolean)
                .join(" · "),
              state: "queued" as const,
            };
          });
    return (
      <div className="flex h-full min-h-0 w-full flex-col items-stretch justify-start gap-3 overflow-y-auto p-4">
        <p className="text-sm text-text-secondary">Pick a session from the list.</p>
        {pick.length > 0 && (
          <ul className="w-full max-w-xl">
            {pick.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className={cn("ui-term-sidebar-row")}
                  onClick={() => setUserSelection(row.id)}
                >
                  <span className="ui-term-sidebar-mark" aria-hidden="true">
                    <span className={STATE_DOT[row.state]} />
                  </span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="ui-term-sidebar-title">{row.title}</span>
                    {row.meta ? <span className="ui-term-sidebar-meta">{row.meta}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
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
