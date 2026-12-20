"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  Loader2,
  MessageSquare,
  Play,
  Sparkles,
  Stethoscope,
  Wrench,
  X,
} from "lucide-react";
import { ChatReplies } from "@bitbaum/chatkit/react";
import { Composer } from "@/components/composer/Composer";
import { readPageContext } from "@fleet/ai-forms/react";
import {
  readAssistantContext,
  subscribeAssistantContext,
  type AssistantProjectContext,
} from "@/lib/assistant-context";
import { readActiveForm, subscribeActiveForm } from "@/lib/active-form";
import { LOKI_PROACTIVE_STARTERS } from "@/config/loki-suggested-actions";
import {
  useProjectDispatch,
  DispatchedNote,
  type ProjectDispatchKind,
} from "@/components/projects/ProjectActionButtons";
import { postJson } from "@/lib/api/fetch";
import { LOKI_OPEN_EVENT } from "@/lib/client-events";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";
import { ProvenanceFooter } from "@/components/loki/ProvenanceFooter";
import { citationsFrom } from "@/components/loki/footers";
import { MarkdownText } from "@/components/ui/markdown-text";
import { pickProvenance } from "@/lib/loki/provenance";
import { readReplies } from "@/lib/loki/replies";
import { readBuildLine } from "@/lib/loki/build-line";
import {
  clearPanelThread,
  panelThreadKey,
  readPanelThread,
  writePanelThread,
  type PanelTurn,
} from "@/lib/loki/panel-thread";
import { isProjectWorkspacePath } from "@/lib/navigation";
import { suggestLokiScreens } from "@/config/screen-registry";
import { readScreenSuggestions } from "@/lib/loki/turn-enrichment";
import { BrowserPermissionCard } from "@/components/loki/BrowserPermissionCard";
import { useRegisterDesktopOverlay } from "@/lib/desktop-overlay-bus";

/** Prior turns sent with an ask, and how much of each. Matches the loop's own trim. */
const HISTORY_TURNS = 8;
const HISTORY_CHARS = 600;

/** One line of the panel's transcript; the shape the device keeps (lib/loki/panel-thread.ts). */
type Turn = PanelTurn;

function subscribeContext(onChange: () => void) {
  return subscribeAssistantContext(onChange);
}

/** One page-derived proposal: a concrete dispatch, one click, inline result. */
function ProposalChip({
  context,
  kind,
  signalKey,
  icon: Icon,
  label,
}: {
  context: AssistantProjectContext;
  kind: ProjectDispatchKind;
  signalKey?: string;
  icon: typeof Wrench;
  label: string;
}) {
  const { state, dispatch } = useProjectDispatch(context.projectId);

  if (state.phase === "done") {
    return (
      <span className="inline-flex min-h-8 items-center px-1">
        <DispatchedNote workspaceKey={context.workspaceKey} />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => dispatch(kind, signalKey)}
        disabled={state.phase === "sending"}
        className="ui-btn-secondary min-h-8 gap-1.5 px-2.5 text-xs"
        title={label}
      >
        {state.phase === "sending" ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="max-w-56 truncate">
          {state.phase === "sending" ? "Dispatching…" : label}
        </span>
      </button>
      {state.phase === "error" && <span className="ui-error text-xs">{state.message}</span>}
    </span>
  );
}

/**
 * The floating assistant. Not a link — a context-aware panel: on a project
 * page it knows the project and proposes the concrete actions its profile
 * calls out (fix an open issue, run the queued next step, diagnose a timeout
 * streak), plus a project-scoped Loki thread inline. Elsewhere it offers the
 * fleet-wide starters. `?` toggles it; `loki:open` opens it prefilled.
 */
export function AskLokiButton({ viewerId = null }: { viewerId?: string | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  // The turns and the scope they belong to, together: a write after a scope
  // change must land under the key the turns came from, never the new one.
  const [thread, setThread] = useState<{ key: string | null; turns: Turn[] }>({
    key: null,
    turns: [],
  });
  const turns = thread.turns;
  const setTurns = useCallback((next: Turn[] | ((prev: Turn[]) => Turn[])) => {
    setThread((prev) => ({
      key: prev.key,
      turns: typeof next === "function" ? next(prev.turns) : next,
    }));
  }, []);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const sentContextRef = useRef<string | null>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The transcript, for the history the next ask sends. A ref, not a dep: the
  // ask callback must not be rebuilt on every turn, and reading the latest
  // value at call time is exactly what is wanted here.
  const turnsRef = useRef<Turn[]>([]);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  const context = useSyncExternalStore(subscribeContext, readAssistantContext, () => null);

  // The transcript lives on the device, one thread per person and per scope:
  // a project page shows that project's thread, every other page the
  // fleet-wide one. Leaving project A for project B shows B's thread (or
  // none), never A's questions as B's context; coming back restores A's, and
  // the next ask sends it as history like any other turn.
  const threadKey = panelThreadKey(viewerId, context?.workspaceKey ?? null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrating the scope's stored thread
    setThread({ key: threadKey, turns: readPanelThread(threadKey) });
  }, [threadKey]);
  useEffect(() => {
    if (thread.key) writePanelThread(thread.key, thread.turns);
  }, [thread]);
  // When a form is open, the assistant edits it instead of answering about it.
  const activeForm = useSyncExternalStore(subscribeActiveForm, readActiveForm, () => null);

  // A dialog you can open with a key and not close with one. `?` toggles this
  // panel open, and Escape did nothing — the same gap the command palette was
  // fixed for once already.
  useEscapeToClose(
    useCallback(() => setOpen(false), []),
    !open,
  );
  useRegisterDesktopOverlay(open);

  useEffect(() => {
    const keyHandler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ".") {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
        return;
      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", keyHandler);
    const unsubDesktop = window.fleetRunner?.onDesktopCommand?.((cmd) => {
      if (cmd === "toggle-chat-dock") setOpen((v) => !v);
    });
    return () => {
      window.removeEventListener("keydown", keyHandler);
      unsubDesktop?.();
    };
  }, []);

  useEffect(() => {
    const eventHandler = (e: Event) => {
      const prompt = (e as CustomEvent<{ prompt: string }>).detail?.prompt ?? "";
      setOpen(true);
      if (prompt.trim()) setInput(prompt.trim());
    };
    window.addEventListener(LOKI_OPEN_EVENT, eventHandler);
    return () => window.removeEventListener(LOKI_OPEN_EVENT, eventHandler);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight });
  }, [turns, asking]);

  // Capture the one field the callback needs as a local, so the closure
  // depends on `workspaceKey` — not the whole `context` object — and the
  // manual deps match what the compiler infers.
  const workspaceKey = context?.workspaceKey ?? null;
  /** Send the box, or — when a suggested reply was tapped — exactly that
   *  reply, leaving whatever is half-typed in the box where it is. */
  const ask = useCallback(
    async (picked?: string) => {
      const message = (picked ?? input).trim();
      if (!message || asking) return;
      if (picked === undefined) setInput("");
      setAskError(null);
      setTurns((prev) => [...prev, { role: "user", text: message }]);
      setAsking(true);

      // A form is open: write into it. Telling the user which fields to type in
      // would be a worse answer than just filling them.
      const form = activeForm?.getAssist();
      if (form) {
        try {
          const result = await form.ask(message);
          setTurns((prev) => [
            ...prev,
            { role: "loki", text: result.ok ? result.message : result.error },
          ]);
        } finally {
          setAsking(false);
        }
        return;
      }

      try {
        const projectKey = workspaceKey;
        // Send the heavy project context once per project thread per page life.
        const includeContext = projectKey != null && sentContextRef.current !== projectKey;
        // What the user can actually see, read from the rendered page — so the
        // answer is grounded in this screen rather than in route metadata.
        const pageContext = readPageContext();
        // The panel's own transcript, so a follow-up has something to follow.
        // These turns live in client state only — without sending them, "and the
        // second one?" reached the model with no first one.
        const history = turnsRef.current.slice(-HISTORY_TURNS).map((t) => ({
          role: t.role === "loki" ? ("assistant" as const) : ("user" as const),
          content: t.text.slice(0, HISTORY_CHARS),
        }));
        const res = await postJson("/api/loki", {
          message,
          ...(pathname ? { currentRoute: pathname } : {}),
          ...(pageContext ? { pageContext } : {}),
          ...(projectKey ? { projectKey, includeContext } : {}),
          ...(history.length > 0 ? { history } : {}),
          replies: true,
        });
        const body = (await res.json()) as {
          ok?: boolean;
          text?: string;
          error?: string;
        } & Record<string, unknown>;
        if (!res.ok || !body.ok || !body.text) {
          setAskError(body.error ?? "Loki did not answer — try again.");
        } else {
          if (includeContext && projectKey) sentContextRef.current = projectKey;
          setTurns((prev) => [
            ...prev,
            {
              role: "loki",
              text: body.text!,
              // The sources travel with the answer so its [F1] markers resolve
              // to the records they name, as they do on /loki.
              meta: {
                ...pickProvenance(body),
                sources: body.sources,
                ...(Array.isArray(body.screenSuggestions)
                  ? { screenSuggestions: body.screenSuggestions }
                  : {}),
                ...(typeof body.modelTier === "string" ? { modelTier: body.modelTier } : {}),
              },
              replies: readReplies(body),
              // Held back by the route when this message did not ask for
              // direction: offered under the answer, not written into it.
              buildLine: readBuildLine(body),
            },
          ]);
        }
      } catch {
        setAskError("Loki is unreachable — network error.");
      } finally {
        setAsking(false);
      }
    },
    [input, asking, workspaceKey, pathname, activeForm, setTurns],
  );

  // /loki IS the assistant; /terminal carries it as its Loki panel (rail or
  // sheet). A floating second entry point there sat on the panel's own Send.
  if (pathname === "/loki" || pathname === "/terminal") return null;

  const canAct = context != null && !context.readonly;

  // Modals render at z-[60]. While a form is open the assistant has to sit
  // above it — otherwise the one moment it can fill a form is the one moment
  // the user cannot reach it.
  const layer = activeForm ? "z-[70]" : "z-40";

  return (
    <>
      {open && (
        <div
          className={`fixed bottom-24 right-4 ${layer} flex max-h-[70vh] w-96 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-border-default bg-surface-overlay shadow-panel-strong sm:right-7`}
          role="dialog"
          aria-label="Loki assistant"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
            <div className="min-w-0">
              <p className="ui-kicker">Loki</p>
              <p className="truncate text-sm font-medium text-text-primary">
                {context ? context.name : "Your fleet"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Link
                href={
                  context ? `/loki?project=${encodeURIComponent(context.workspaceKey)}` : "/loki"
                }
                className="ui-btn-ghost min-h-8 gap-1 px-2 text-xs"
                title="Continue in the full Loki workspace"
              >
                Full Loki <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </Link>
              {turns.length > 0 && !asking && (
                <button
                  type="button"
                  onClick={() => {
                    clearPanelThread(threadKey);
                    setTurns([]);
                    setAskError(null);
                  }}
                  className="ui-btn-ghost min-h-8 px-2 text-xs"
                  title="Forget this thread on this device"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="ui-btn-icon"
                aria-label="Close assistant"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div ref={transcriptRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {/* A form is open — say so, because what the assistant does next is
                edit that form rather than answer a question about the fleet. */}
            {activeForm && (
              <div className="ui-assist-row rounded-lg border border-border-subtle bg-surface-raised px-2.5 py-2">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-text" aria-hidden="true" />
                <span className="min-w-0 grow truncate text-xs text-text-secondary">
                  Filling <span className="text-text-primary">{activeForm.title}</span>
                </span>
              </div>
            )}

            {/* Page-aware proposals: everything the page called out, one click each. */}
            <div className={activeForm ? "hidden" : "space-y-2"}>
              <p className="ui-micro-label">
                {context ? "Proposed for this project" : "Start somewhere"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {canAct &&
                  context.signals.map((signal) => (
                    <ProposalChip
                      key={signal.key}
                      context={context}
                      kind="fix_signal"
                      signalKey={signal.key}
                      icon={Wrench}
                      label={`Fix: ${signal.label.toLowerCase()}`}
                    />
                  ))}
                {canAct && context.nextStep && (
                  <ProposalChip
                    context={context}
                    kind="next_step"
                    icon={Play}
                    label="Run next step"
                  />
                )}
                {canAct && context.timeoutStreak >= 2 && (
                  <ProposalChip
                    context={context}
                    kind="diagnose_timeouts"
                    icon={Stethoscope}
                    label={`Diagnose ${context.timeoutStreak} timed-out runs`}
                  />
                )}
                {!context &&
                  LOKI_PROACTIVE_STARTERS.map((starter) => (
                    <button
                      key={starter.id}
                      type="button"
                      onClick={() => setInput(starter.prompt)}
                      className="ui-btn-secondary min-h-8 px-2.5 text-xs"
                    >
                      {starter.label}
                    </button>
                  ))}
                {context && !canAct && (
                  <p className="text-xs text-text-muted">
                    Team project — ask about it below; actions are owner-only.
                  </p>
                )}
                {canAct &&
                  context.signals.length === 0 &&
                  !context.nextStep &&
                  context.timeoutStreak < 2 && (
                    <p className="text-xs text-text-muted">
                      No open callouts — ask anything about this project below.
                    </p>
                  )}
              </div>
            </div>

            {turns.map((turn, i) => (
              <div key={i} className={turn.role === "user" ? "text-right" : ""}>
                {turn.role === "user" ? (
                  <p className="inline-block max-w-[90%] whitespace-pre-wrap rounded-lg bg-surface-raised px-3 py-2 text-left text-sm text-text-primary">
                    {turn.text}
                  </p>
                ) : (
                  // Rendered, not printed: an answer is markdown with [F1]
                  // citations, and this panel used to show the asterisks and
                  // the bare handles.
                  <MarkdownText text={turn.text} citations={citationsFrom(turn.meta ?? null)} />
                )}
                {turn.role === "loki" && <ProvenanceFooter meta={turn.meta ?? null} />}
                {/* The build line the answer ended with, when nobody asked for
                    one: a suggestion to pick up, not the answer's last word.
                    Tapping puts it in the box; sending is still the person's. */}
                {turn.role === "loki" && turn.buildLine && (
                  <div className="mt-1 space-y-1">
                    <p className="ui-micro-label">Next build, if you want it</p>
                    <button
                      type="button"
                      onClick={() => {
                        setInput(turn.buildLine ?? "");
                        inputRef.current?.focus();
                      }}
                      className="ui-btn-ghost min-h-8 max-w-full justify-start px-2 text-left text-xs"
                    >
                      <span className="truncate">{turn.buildLine}</span>
                    </button>
                  </div>
                )}
                {/* Under the latest answer only, and never while the next
                    turn is on its way — the same rule as every chat in the
                    fleet (chatkit's ChatThread). */}
                {turn.role === "loki" && i === turns.length - 1 && !asking && turn.replies && (
                  <ChatReplies replies={turn.replies} onPick={(r) => void ask(r)} />
                )}
                {turn.role === "loki" && (
                  <BrowserPermissionCard content={turn.text} meta={turn.meta} />
                )}
                {turn.role === "loki" &&
                  i === turns.length - 1 &&
                  !asking &&
                  (() => {
                    const fromServer = readScreenSuggestions(turn.meta);
                    const lastUser = turns
                      .slice(0, i)
                      .reverse()
                      .find((t) => t.role === "user");
                    const suggested =
                      fromServer.length > 0
                        ? fromServer.filter((s) => !pathname || s.href !== pathname)
                        : suggestLokiScreens(
                            `${lastUser?.text ?? ""} ${turn.text}`,
                            pathname,
                            2,
                          ).map((s) => ({
                            id: s.id,
                            label: s.label,
                            href: s.href,
                            reason: s.whenToUse,
                          }));
                    if (suggested.length === 0) return null;
                    return (
                      <div className="mt-2 space-y-1.5" role="group" aria-label="Suggested screens">
                        {suggested.map((s) => (
                          <Link
                            key={s.id}
                            href={s.href}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between gap-2 rounded-lg border border-accent-primary/35 bg-accent-primary/10 px-2.5 py-1.5 text-start text-xs text-text-primary hover:bg-accent-primary/15"
                          >
                            <span className="min-w-0">
                              <span className="block font-medium">{s.label}</span>
                              <span className="block truncate text-xs text-text-secondary">
                                {s.reason}
                              </span>
                            </span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-accent-primary" />
                          </Link>
                        ))}
                      </div>
                    );
                  })()}
              </div>
            ))}
            {asking && (
              <p className="flex items-center gap-2 text-xs text-text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Loki is
                thinking…
              </p>
            )}
            {askError && <p className="ui-error text-xs">{askError}</p>}
          </div>

          {/*
            The fleet's composer (loki/Composer.tsx → chatkit), with its
            microphone: this is a box that sends a message in a conversation.
            It is a multi-line box, which matters: "Plan my day" on /today
            prefills it with a prompt joined by "\n", and the single-line
            <input> it once was silently stripped every newline (measured
            2026-09-18). Enter sends and Shift+Enter breaks the line.

            A send while an answer is on its way keeps the draft (`false`);
            the box itself clears after a send, so `ask` gets the text.
          */}
          <div className="border-t border-border-subtle p-3">
            <Composer
              value={input}
              onValueChange={setInput}
              inputRef={inputRef}
              onSend={(text) => {
                if (asking) return false;
                void ask(text);
              }}
              sending={asking}
              attach={false}
              density="compact"
              placeholder={
                activeForm
                  ? `Describe or change ${activeForm.title}…`
                  : context
                    ? `Ask about ${context.name}…`
                    : "Ask across your fleet…"
              }
              ariaLabel="Ask Loki"
            />
          </div>
        </div>
      )}

      {!isProjectWorkspacePath(pathname) && (
        <button
          onClick={() => setOpen((v) => !v)}
          className={`ui-fab fixed bottom-7 right-7 ${layer} hidden h-14 w-14 items-center justify-center active:scale-95 md:flex focus-visible:ring-2 focus-visible:ring-accent-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
          title={open ? "Close Loki (press ?)" : "Open Loki (press ?)"}
          aria-label={open ? "Close Loki assistant" : "Open Loki assistant"}
          aria-expanded={open}
        >
          <MessageSquare className="h-6 w-6" />
        </button>
      )}
    </>
  );
}
