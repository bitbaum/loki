"use client";

import { useState, type ComponentProps, type MutableRefObject } from "react";
import { useClaudeTranscript } from "@/hooks/use-claude-transcript";
import type { BuilderChannel } from "@/lib/event-stream-types";
import type { TerminalViewMode } from "@/config/terminal-modes";
import { screenWaitsOnYou } from "@/lib/terminal-commands";
import { isShellTab } from "@/lib/shell-session";
import { sessionCanonicalState } from "@/lib/session-primary-action";
import { asksForFeedback } from "@/lib/terminal-suggestions";
import type { SessionStatus } from "@/lib/terminal-session-status";
import { useConversationTurn } from "./ClaudeChatView";
import { useScreenActions } from "./use-screen-actions";
import { SessionInfo, sessionInfoFrom } from "./SessionInfo";
import { SessionComposer } from "./SessionComposer";
import { TerminalMobileDock } from "./TerminalMobileDock";

/**
 * ONE reading of the attached session, for every view of it.
 *
 * The conversation is read here, not inside the chat view: the chat, the
 * model chip and the primary button share it, and switching Chat ↔ Terminal
 * no longer closes one stream and opens another (the terminal view's model
 * chip used to open its own). What the screen needs typed is read here too,
 * once, for the strip that offers it and for the button that turns to Reply.
 * Out of it comes the session's state in the run-status SSOT's words — the
 * header and the button read this, never a view's own guess.
 */
export function useSessionReading({
  tab,
  agent,
  pane,
  channel,
  readScreenRef,
  stream,
  onKey,
}: {
  tab: string | null;
  agent: string | null;
  pane: TerminalViewMode;
  channel: BuilderChannel;
  readScreenRef: MutableRefObject<((rows: number) => string[]) | null>;
  /** The tab's status from Control's stream. */
  stream: SessionStatus | null;
  onKey: (bytes: string) => void | Promise<void>;
}) {
  const readsLog = Boolean(tab) && !isShellTab(tab) && (agent === "claude" || pane === "chat");
  const transcript = useClaudeTranscript(readsLog ? tab : null, channel);
  const turn = useConversationTurn(transcript);
  const screenActs = useScreenActions(readScreenRef, agent);
  const state = sessionCanonicalState({
    stream,
    transcript:
      transcript.received && transcript.connected
        ? { working: turn.working, asking: turn.asking }
        : null,
    screenAsks: pane === "terminal" && screenWaitsOnYou(screenActs),
  });
  // Words to send from outside the box (a reply row under the answer), and
  // the nudge that scrolls the conversation to what was just sent.
  const [sendRequest, setSendRequest] = useState<{ text: string; nonce: number } | null>(null);
  const [follow, setFollow] = useState(0);
  // The tool row's session chip: Claude Code's model, effort and mode from
  // the log read above; another agent's chip by its command.
  const infoAgent = agent ?? (pane === "chat" ? "claude" : null);
  const tools =
    infoAgent === "claude" ? (
      <SessionInfo
        {...sessionInfoFrom(transcript.items)}
        tab={tab}
        channel={channel}
        onKey={onKey}
      />
    ) : infoAgent ? (
      <SessionInfo model={null} mode={null} onKey={onKey} agent={infoAgent} />
    ) : null;
  return {
    transcript,
    turn,
    screenActs,
    state,
    tools,
    sendRequest,
    send: (text: string) => setSendRequest({ text, nonce: Date.now() }),
    follow,
    sent: () => setFollow((n) => n + 1),
  };
}

/**
 * The ONE box for the agent, under every view and at every width: the same
 * instance stays mounted across Chat, Terminal and Browser, so a half-written
 * message survives a switch and the box never changes shape. Its one primary
 * button follows the session's canonical state (Send · Stop · Reply).
 * Microphone, screenshots and the prompt library are in it; the keys a phone
 * lacks hang off the terminal.
 */
export function SessionDock({
  view,
  reading,
  box,
  screenNext,
  onExplain,
  onKey,
  keysOpen,
  onKeysOpenChange,
  immersive,
  onShowTerminal,
}: {
  view: TerminalViewMode;
  reading: ReturnType<typeof useSessionReading>;
  /** The box's session props (TerminalSurface's `sessionBox`) and its tab. */
  box: Omit<
    ComponentProps<typeof SessionComposer>,
    "state" | "suggestions" | "offerFeedback" | "onExplain" | "density" | "tools"
  >;
  /** Read off the terminal's screen: its next steps, and whether it asks for
   *  feedback the agent cannot reach. Used in the terminal view only. */
  screenNext: { steps: readonly string[]; asksForFeedback: boolean };
  onExplain?: () => void;
  onKey: (bytes: string) => void;
  keysOpen: boolean;
  onKeysOpenChange: (open: boolean) => void;
  immersive: boolean;
  onShowTerminal: () => void;
}) {
  const terminal = view === "terminal";
  // The agent asked for feedback it cannot reach: in its last answer, or on
  // its screen. Offered as one press — attach Loki's reports.
  const offerFeedback =
    view === "chat"
      ? asksForFeedback(reading.turn.reply)
      : terminal && !keysOpen && screenNext.asksForFeedback;
  return (
    <TerminalMobileDock
      view={view}
      onKey={onKey}
      keysOpen={keysOpen}
      onKeysOpenChange={onKeysOpenChange}
      immersive={immersive}
      tools={reading.tools}
      box={(tools) => (
        <SessionComposer
          {...box}
          state={reading.state}
          // Keys open is a person driving the screen: the next-step row
          // steps aside so the terminal keeps its lines. The conversation
          // offers its next steps under the answer instead.
          suggestions={terminal && !keysOpen ? screenNext.steps.slice(0, 2) : []}
          offerFeedback={offerFeedback}
          onExplain={view !== "browser" && !(terminal && keysOpen) ? onExplain : undefined}
          density={immersive || view === "browser" ? "compact" : "comfortable"}
          tools={tools}
          onOpenKeys={terminal ? () => onKeysOpenChange(true) : undefined}
          onShowTerminal={terminal ? undefined : onShowTerminal}
          sendRequest={reading.sendRequest}
          onSent={reading.sent}
        />
      )}
    />
  );
}
