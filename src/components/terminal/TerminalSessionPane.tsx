import { useState, type ComponentProps } from "react";
import { ScreenPane } from "@/components/screen/ScreenPane";
import { isHomeTab } from "@/lib/home-terminal";
import { isShellTab } from "@/lib/shell-session";
import { ClaudeChatView } from "./ClaudeChatView";
import { TerminalView } from "./TerminalView";
import type { sessionLayout } from "./session-layout";

type Chat = ComponentProps<typeof ClaudeChatView>;
type Terminal = ComponentProps<typeof TerminalView>;

export function TerminalSessionPane({
  pane,
  tab: activeTab,
  transport,
  channel,
  activeAgentId,
  headerAgent,
  waitingReason,
  engineNotice,
  permission,
  setLiveState,
  sendReported,
  showTerminal,
  onExplain,
  sessionDraft,
  projectKey,
  onTranscriptUnavailable,
  rawTab,
  liveKeys,
  focusTerminal = false,
  writeToSession,
  immersive,
  stalledHint,
  font,
  setGeometry,
  paneActions,
  readScreenRef,
  showChat,
}: {
  pane: ReturnType<typeof sessionLayout>["bodyView"];
  tab: string;
  transport: Terminal["transport"];
  channel: Chat["channel"];
  activeAgentId: Chat["agentId"];
  headerAgent: string | null;
  waitingReason: Chat["waitingReason"];
  engineNotice?: string | null;
  permission: Chat["permission"];
  setLiveState: Terminal["onLive"];
  sendReported: Chat["onKey"];
  showTerminal: Chat["onShowTerminal"];
  onExplain: Chat["onExplain"];
  sessionDraft: Chat["draft"];
  projectKey: Chat["project"];
  onTranscriptUnavailable: Chat["onUnavailable"];
  rawTab: boolean;
  liveKeys: boolean;
  /** True after the person opened or started this session on purpose. */
  focusTerminal?: boolean;
  writeToSession: Terminal["onActivate"];
  immersive: boolean;
  stalledHint: Terminal["stalledHint"];
  font: Terminal["font"];
  setGeometry: Terminal["onGeometry"];
  paneActions: Terminal["actions"];
  readScreenRef: Terminal["readScreenRef"];
  showChat: Terminal["onShowChat"];
}) {
  // The terminal stays attached behind Chat and the browser once it was
  // opened: switching used to end its stream, and coming back said
  // "Connecting…" every time (R41). Another session starts afresh.
  const key = `${channel}:${activeTab}`;
  const shown = pane === "terminal";
  const [attached, setAttached] = useState<string | null>(null);
  if (shown && attached !== key) setAttached(key);
  return (
    <div className="relative h-full min-h-0">
      {(shown || attached === key) && (
        <div
          key={key}
          className={shown ? "ui-term-pane" : "ui-term-pane ui-term-pane-kept"}
          inert={!shown}
        >
          <TerminalView
            shown={shown}
            transport={transport}
            fill
            // Live keystrokes (on by default on a computer, off on a phone, where
            // a soft keyboard fights a terminal canvas): pressing the screen gives
            // it the keyboard. Off, pressing it puts the cursor in the session box.
            interactive={rawTab || liveKeys}
            aiTool={!isShellTab(activeTab) && (isHomeTab(activeTab) || Boolean(headerAgent))}
            // The keyboard stays out of the live terminal until a click into it,
            // or until the person opened or started this session on purpose.
            autoFocus={focusTerminal}
            onActivate={rawTab || liveKeys ? undefined : writeToSession}
            compactChrome={immersive}
            stalledHint={stalledHint}
            font={font}
            onLive={setLiveState}
            onGeometry={setGeometry}
            actions={paneActions}
            readScreenRef={readScreenRef}
            onShowChat={showChat}
          />
        </div>
      )}
      {pane === "browser" && <ScreenPane />}
      {pane === "chat" && (
        <ClaudeChatView
          waitingReason={waitingReason}
          engineNotice={engineNotice}
          permission={permission}
          key={`chat:${channel}:${activeTab}`}
          tab={activeTab}
          channel={channel}
          agentId={activeAgentId}
          agentLabel={headerAgent ?? undefined}
          onLive={setLiveState}
          onKey={sendReported}
          onShowTerminal={showTerminal}
          onExplain={onExplain}
          draft={sessionDraft}
          project={projectKey}
          onUnavailable={onTranscriptUnavailable}
        />
      )}
    </div>
  );
}
