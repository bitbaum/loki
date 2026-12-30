"use client";

import { SUCCESSOR_BRIEF } from "@/lib/handoff/successor-brief";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ChevronRight, Loader2, MessageCircle, TerminalSquare } from "lucide-react";
import { AnswerActions } from "@/components/loki/AnswerActions";
import { MarkdownText } from "@/components/ui/markdown-text";
import { useClaudeTranscript } from "@/hooks/use-claude-transcript";
import { useSessionTranscript } from "@/hooks/use-session-transcript";
import {
  describeToolRun,
  groupTranscript,
  lastConversationItem,
  turnElapsedLabel,
  type TranscriptBlock,
  type TranscriptItem,
} from "@/lib/claude-transcript";
import type { BuilderChannel } from "@/lib/constants/statuses";
import {
  asksForFeedback,
  limitSteps,
  stepLabel,
  suggestFromReply,
} from "@/lib/terminal-suggestions";
import { useAiNextSteps } from "@/hooks/use-ai-next-steps";
import { useStableSteps } from "@/hooks/use-stable-steps";
import { runAction, screenActions } from "@/lib/terminal-commands";
import { LOKI_SENT_COPY, TERMINAL_CHAT_COPY } from "@/config/terminal-copy";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { humanToolLine } from "@/lib/tool-line";
import { SessionComposer } from "./SessionComposer";
import { ReplySteps } from "./SuggestionChips";
import type { LaunchPermission } from "@/lib/permission-level";
import { SessionInfo, sessionInfoFrom } from "./SessionInfo";
import {
  dispatchMessageDisplay,
  isTranscriptInterruption,
  transcriptActivity,
  toolWasInterrupted,
} from "@/lib/terminal-conversation";
import { RevealTurn } from "@/components/loki/RevealTurn";

/** No frame after this long → say so, and offer the raw terminal. */
const SILENCE_HINT_MS = 8000;
const FOLLOW_THRESHOLD_PX = 120;

type ToolItem = Extract<TranscriptItem, { kind: "tool" }>;

/**
 * The live Claude Code session as a conversation — the same session the
 * terminal view shows, read from Claude Code's own log instead of its screen.
 *
 * Built to be the place you work all day from a phone: your messages as
 * bubbles, Claude's answers as readable text, every run of tool calls folded
 * into one tappable line, and Claude's permission questions answered with
 * buttons rather than by reading a TUI and pressing digits. Typing goes into
 * the very same PTY (as a bracketed paste, so newlines do not send early);
 * the raw terminal stays one tap away.
 */
export function ClaudeChatView({
  tab,
  channel,
  onKey,
  onShowTerminal,
  onUnavailable,
  onLive,
  onExplain,
  draft,
  project = null,
  waitingReason = null,
  engineNotice,
  permission = null,
  agentId = "claude",
  agentLabel,
}: {
  /** Why the session's screen is waiting on the person, when it is. */
  waitingReason?: string | null;
  engineNotice?: string | null;
  /** What the session was started to do without asking. */
  permission?: LaunchPermission | null;
  /** The project's name in Loki — whose records the box can attach. */
  project?: string | null;
  /** Active CLI agent id ("claude", "codex", "cursor"…). */
  agentId?: string | null;
  /** Human-readable name for the active CLI agent. */
  agentLabel?: string;
  /** "What's going on?" — Loki explains the session (first chip above the box). */
  onExplain?: () => void;
  /** Words for the box from Loki's summary, for the person to check and send. */
  draft?: { text: string; nonce: number } | null;
  onLive?: (state: "live" | "connecting" | "stalled") => void;
  tab: string;
  channel: BuilderChannel;
  /** Write raw bytes into the session's PTY (TerminalSurface's sendKey).
   *  Resolves once the bytes have left, so Enter can follow a long paste. */
  onKey: (bytes: string) => void | Promise<void>;
  onShowTerminal: () => void;
  /** The builder is connected but never sends this session's conversation
   *  (an older Loki Desktop). The caller shows the terminal instead — a
   *  screen explaining runner versions is a dead end, not a view. */
  onUnavailable?: () => void;
}) {
  const effectiveAgent = agentId || "claude";
  const effectiveLabel =
    agentLabel || (effectiveAgent === "claude" ? "Claude" : aiToolName(effectiveAgent));
  const claudeTranscript = useClaudeTranscript(effectiveAgent === "claude" ? tab : null, channel);
  const otherTranscript = useSessionTranscript(
    effectiveAgent === "claude" ? null : tab,
    channel,
    effectiveAgent,
  );
  const { items, connected, received, sessionId } =
    effectiveAgent === "claude" ? claudeTranscript : otherTranscript;
  useEffect(() => {
    onLive?.(!received ? "connecting" : connected ? "live" : "stalled");
  }, [connected, received, onLive]);
  const blocks = groupTranscript(
    items.filter((item) => item.kind !== "user" || !item.text.startsWith(SUCCESSOR_BRIEF)),
  );
  const last = lastConversationItem(items);
  const now = useSecondTick(last?.kind === "user" || last?.kind === "tool");
  const activity = transcriptActivity(items, now, connected, effectiveLabel, waitingReason);
  const working = activity.working;
  const liveStatus = activity.label;
  // The agent has finished and is waiting for you: its last reply says what it
  // is waiting on, so the next step is one tap. The rules answer at once; the
  // fast model reads the whole reply and its steps lead once they arrive.
  const reply = last?.kind === "assistant" ? last.text : null;
  const aiSteps = useAiNextSteps(reply, "reply", tab, effectiveAgent);
  const stable = useStableSteps(reply, aiSteps, reply ? suggestFromReply(reply) : []);
  // A usage limit is answered with the agent's own commands, not sentences.
  const limited = limitSteps(reply, effectiveAgent);
  const suggestions = limited.length > 0 ? limited : stable;
  // The agent is signed out: nothing else can happen until it signs in, so
  // that is the one thing offered. The terminal view has had this button
  // (TerminalActions); this view, the one a session opens in, showed only the
  // agent's own words, "Please run /login", and chips that would fail the same
  // way (owner on a phone, 2026-11-11: could not find how to sign in).
  const signIn = reply
    ? (screenActions(reply.split("\n"), effectiveAgent).find((a) => a.typed === "/login") ?? null)
    : null;
  // A reply row pressed under the answer: sent by the box, the one send path.
  const [sendRequest, setSendRequest] = useState<{ text: string; nonce: number } | null>(null);
  // How long this turn has been going, from your last message — the Claude
  // app's "✳ 13 s". A run with no clock reads the same at second 2 and
  // minute 20, which is how a stuck turn hides.
  const turnStart = working
    ? ([...items].reverse().find((i) => i.kind === "user")?.at ?? null)
    : null;
  const elapsed = turnElapsedLabel(turnStart, now);

  const [silent, setSilent] = useState(false);
  useEffect(() => {
    if (received) return;
    const t = window.setTimeout(() => setSilent(true), SILENCE_HINT_MS);
    return () => window.clearTimeout(t);
  }, [received]);
  const onUnavailableRef = useRef(onUnavailable);
  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
  });
  useEffect(() => {
    if (silent && connected && !received) onUnavailableRef.current?.();
  }, [silent, connected, received]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_THRESHOLD_PX);
  };
  useLayoutEffect(() => {
    if (following) endRef.current?.scrollIntoView({ block: "end" });
  }, [items, following]);

  return (
    <div className="ui-claude-chat" data-fc-place="tab">
      <div ref={scrollRef} className="ui-loki-thread" onScroll={onScroll}>
        <div className="ui-loki-thread-inner ui-claude-chat-inner">
          {engineNotice && (
            <p className="ui-chat-meta" role="status">
              {engineNotice}
            </p>
          )}
          {!received || items.length === 0 ? (
            <ChatEmpty
              received={received}
              silent={silent}
              connected={connected}
              started={sessionId !== null}
              // A name is only passed for a tool the runner reports running.
              running={agentLabel !== undefined}
              agentLabel={effectiveLabel}
              onShowTerminal={onShowTerminal}
            />
          ) : (
            blocks.map((block) => <Block key={blockKey(block)} block={block} />)
          )}
          {!working && signIn && (
            <section
              className="ui-term-actions"
              aria-label={`${effectiveLabel} needs you to sign in`}
            >
              <p className="ui-term-actions-why">
                <span>
                  {effectiveLabel} is signed out here, so it cannot work until you sign in again.
                  This opens the terminal and prints a link: open it, approve, and paste the code
                  back.
                </span>
              </p>
              <button
                type="button"
                className="ui-btn-primary ui-tap"
                onClick={() => {
                  void runAction(onKey, signIn);
                  onShowTerminal();
                }}
              >
                Sign {effectiveLabel} in
              </button>
            </section>
          )}
          {!working && !signIn && (
            <ReplySteps
              steps={suggestions}
              onPick={(text) => setSendRequest({ text, nonce: Date.now() })}
              label={(s) => stepLabel(s, effectiveAgent)}
            />
          )}
          <div ref={endRef} />
        </div>
      </div>

      {!following && (
        <button
          type="button"
          className="ui-loki-jump"
          onClick={() => {
            setFollowing(true);
            endRef.current?.scrollIntoView({ behavior: "smooth" });
          }}
          aria-label="Jump to the latest message"
        >
          <ArrowDown className="h-4 w-4" aria-hidden />
        </button>
      )}

      <div className="ui-claude-chat-dock">
        {liveStatus && (
          <div className="ui-claude-live" role="status" aria-live="polite">
            {working && !activity.quiet && (
              <Loader2 className="ui-spinner h-4 w-4 shrink-0" aria-hidden />
            )}
            <span className="min-w-0 flex-1">{liveStatus}</span>
            {working && !activity.quiet && elapsed && (
              <span className="ui-claude-live-time">{elapsed}</span>
            )}
            {(activity.quiet ||
              last?.kind === "tool" ||
              waitingReason === "pin" ||
              waitingReason === "sign_in" ||
              waitingReason === "dialog") && (
              <button
                type="button"
                className="ui-btn-ghost ui-tap shrink-0"
                onClick={onShowTerminal}
              >
                View terminal
              </button>
            )}
          </div>
        )}
        {/* THE session box — the same one the terminal view shows, so a
            message is written the same way in either view. A message written
            mid-run is QUEUED by Claude Code; Stop is Esc. */}
        <SessionComposer
          tab={tab}
          channel={channel}
          onKey={onKey}
          live={connected}
          agent={effectiveAgent}
          agentLabel={effectiveLabel}
          project={project}
          sendRequest={sendRequest}
          offerFeedback={asksForFeedback(reply)}
          onExplain={onExplain}
          draft={draft}
          working={working}
          onShowTerminal={onShowTerminal}
          onSent={() => setFollowing(true)}
          tools={
            <SessionInfo
              {...sessionInfoFrom(items)}
              tab={tab}
              channel={channel}
              onKey={onKey}
              permission={permission}
            />
          }
        />
      </div>
    </div>
  );
}

/**
 * Before the first message, the screen names the one state it is in, and the
 * composer below stays live in every one of them — typing reaches the session
 * whether or not the conversation view can read it back.
 *
 * "No conversation yet" used to cover three different facts: the runner has
 * not answered (old runner, or nothing running), Claude is open but has not
 * written a log, and the session is simply empty. They need different next
 * steps, so they get different words.
 */
function ChatEmpty({
  received,
  silent,
  connected,
  started,
  running,
  agentLabel,
  onShowTerminal,
}: {
  received: boolean;
  silent: boolean;
  connected: boolean;
  started: boolean;
  running: boolean;
  agentLabel: string;
  onShowTerminal: () => void;
}) {
  if (!received && !silent) {
    return (
      <div className="ui-claude-chat-empty" role="status">
        <Loader2 className="ui-spinner h-5 w-5 text-text-muted" aria-hidden />
        <p className="text-sm text-text-tertiary">Opening the conversation…</p>
      </div>
    );
  }
  const [title, body] = received
    ? started
      ? ["Nothing said yet", `Write the first message below. It goes straight to ${agentLabel}.`]
      : running
        ? // Running, with no conversation Loki can read: never "not started" (R36).
          [`${agentLabel} is running`, "Its conversation cannot be read here. Open the terminal."]
        : [
            "No AI tool is running in this session",
            "Open the terminal to look at it, or start a new session.",
          ]
    : connected
      ? // Only seen by a caller that does not take onUnavailable; the
        // terminal surface switches to the terminal instead.
        ["Showing the terminal instead", "This runner does not send the conversation view."]
      : ["Reconnecting…", "Lost the connection to the runner. Trying again."];
  return (
    <div className="ui-claude-chat-empty" role="status">
      <MessageCircle className="h-6 w-6 text-text-muted" aria-hidden />
      <p className="text-base font-medium text-text-primary">{title}</p>
      <p className="max-w-xs text-center text-sm text-text-tertiary">{body}</p>
      {(!received || !started) && (
        <button type="button" className="ui-btn-secondary ui-btn-sm" onClick={onShowTerminal}>
          <TerminalSquare className="h-4 w-4" aria-hidden /> Open the terminal
        </button>
      )}
    </div>
  );
}

function blockKey(block: TranscriptBlock): string {
  return block.type === "tools" ? `tools:${block.id}` : block.item.id;
}

function Block({ block }: { block: TranscriptBlock }) {
  if (block.type === "tools") return <ToolRun tools={block.items} />;
  if (block.type === "compaction")
    return (
      <details className="ui-claude-compaction group/compaction">
        <summary className="ui-claude-compaction-summary">
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 transition-transform group-open/compaction:rotate-90"
            aria-hidden
          />
          {TERMINAL_CHAT_COPY.compacted}
        </summary>
        <pre className="ui-claude-tool-result">{block.item.text}</pre>
      </details>
    );
  if (block.type === "setting")
    return (
      <p className={block.item.value ? "ui-claude-setting" : "ui-claude-setting ui-error"}>
        {block.item.text}
      </p>
    );
  const { item } = block;
  if (item.kind === "user") {
    if (isTranscriptInterruption(item.text))
      return <p className="ui-claude-live">Stopped by you</p>;
    const display = dispatchMessageDisplay(item.text);
    return (
      <div className="ui-loki-turn-user">
        <div className="ui-loki-turn-user-stack">
          <div className="ui-loki-bubble ui-loki-bubble-user">
            <p className="whitespace-pre-wrap break-words">{display.text}</p>
            {display.details && (
              <details className="ui-bubble-details group/details">
                <summary className="ui-bubble-details-summary">
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 transition-transform group-open/details:rotate-90"
                    aria-hidden
                  />
                  {LOKI_SENT_COPY.fold}
                </summary>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">
                  {display.details}
                </pre>
              </details>
            )}
          </div>
          {/* Loki typed it in, not the person: said, so a task they never
              wrote does not read as their own words. */}
          {display.details && <span className="ui-chat-meta pr-1">{LOKI_SENT_COPY.byline}</span>}
        </div>
      </div>
    );
  }
  return (
    <RevealTurn>
      <div className="ui-loki-answer">
        <MarkdownText text={item.text} className="space-y-2" />
      </div>
      <AnswerActions text={item.text} />
    </RevealTurn>
  );
}

/** Now, refreshed every second while `on` — for the turn clock. */
function useSecondTick(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

/** A folded run of tool calls: one line, tap to see each call and its result.
 *  A single call says what it did in words ("Ran tests", "Edited Header.tsx");
 *  the command itself is in the detail (lib/tool-line). */
function ToolRun({ tools }: { tools: ToolItem[] }) {
  const [open, setOpen] = useState(false);
  const running = tools.some((t) => t.status === "running");
  const failed = tools.some((t) => t.status === "error" && !toolWasInterrupted(t));
  const interrupted = tools.some(toolWasInterrupted);
  return (
    <div className="ui-claude-tools">
      <button
        type="button"
        className="ui-claude-tools-summary"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {running && <Loader2 className="ui-spinner h-3.5 w-3.5 shrink-0" aria-hidden />}
        <span className="min-w-0 truncate">
          {tools.length === 1 ? humanToolLine(tools[0]) : describeToolRun(tools)}
        </span>
        {failed && <span className="ui-claude-tools-failed">failed</span>}
        {interrupted && !failed && <span className="text-xs">stopped</span>}
        <ChevronRight
          className={
            open
              ? "h-4 w-4 shrink-0 rotate-90 transition-transform"
              : "h-4 w-4 shrink-0 transition-transform"
          }
          aria-hidden
        />
      </button>
      {open && (
        <ul className="ui-claude-tools-list">
          {tools.map((t) => (
            <ToolRow key={t.id} tool={t} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ToolRow({ tool }: { tool: ToolItem }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        className="ui-claude-tool"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        disabled={!tool.result}
      >
        <span
          className={`ui-claude-tool-dot ui-claude-tool-${toolWasInterrupted(tool) ? "stopped" : tool.status}`}
          aria-hidden
        />
        <span className="shrink-0 font-medium text-text-secondary">{tool.name}</span>
        <span className="min-w-0 truncate font-mono text-text-tertiary">{tool.summary}</span>
      </button>
      {open && tool.result && <pre className="ui-claude-tool-result">{tool.result}</pre>}
    </li>
  );
}
