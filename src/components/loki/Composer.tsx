"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioLines, FolderKanban, Plus, X } from "lucide-react";
import {
  composerChips,
  fillSuggestedAction,
  type LokiComposerChip,
} from "@/config/loki-suggested-actions";
import type { ExecutorHonestyLabel } from "@/lib/executor-honesty";
import type { SiteContext } from "@/hooks/use-site-handoff";
import { Composer } from "@/components/composer/Composer";
import { projectTitle } from "@/lib/project-display";
import { formatViewerDateTime } from "@/lib/dates";
import { isOldDraft, lokiDraftWrittenAt, readLokiDraft, writeLokiDraft } from "@/lib/loki/draft";
import type { Attachment, LokiProject, ModelChoice } from "./types";

/** Whether work sent to the project will run, as the dot on its pill. */
const SCOPE_DOT: Record<ExecutorHonestyLabel["kind"], string> = {
  queued: "ui-loki-scope-dot",
  "builder-starting": "ui-loki-scope-dot ui-loki-scope-dot-builder-starting",
  "needs-builder": "ui-loki-scope-dot ui-loki-scope-dot-needs-builder",
  "needs-github": "ui-loki-scope-dot ui-loki-scope-dot-needs-github",
  "needs-gateway": "ui-loki-scope-dot ui-loki-scope-dot-needs-gateway",
};

const IMAGE_ONLY_DEFAULT = "What's wrong here and what should we change?";

/**
 * Loki chat's use of THE composer (components/composer/Composer.tsx).
 *
 * What is Loki-chat-specific lives here and only here: the suggestion chips an
 * empty thread offers, and the project scope the next message is aimed at.
 * Text, attachments, voice, the model picker and Send/Stop are the shared
 * composer's — the same ones the terminal's Ask / Inject rail now uses.
 *
 * ── What changed, and why ────────────────────────────────────────────────────
 * The composer used to stack up to FIVE rows — scope pills, suggestion chips,
 * the textarea, staged attachments, then a tools row — so on a phone the input
 * you came to use was a band in the middle of its own furniture. There is the
 * text, and one row of controls under it. Everything else appears only when it
 * has something to say.
 */
export function LokiComposer({
  disabled,
  sending,
  onSend,
  onStop,
  defaultText = "",
  selectedProjects = [],
  projectCount = 0,
  sharedProjectCount = 0,
  selectedGoal = null,
  onRemoveProject,
  onOpenProjects,
  dispatchHonesty = null,
  showStarters = true,
  draftKey,
  queue = false,
  onTalk,
  context = null,
  onContextUsed,
  freshRequest = 0,
}: {
  disabled: boolean;
  sending: boolean;
  onSend: (
    text: string,
    choice: ModelChoice,
    attachments: Attachment[],
    opts?: { chatOnly?: boolean },
  ) => void;
  /** Cancel the turn in flight. The send button becomes this while one runs. */
  onStop: () => void;
  defaultText?: string;
  selectedProjects?: string[];
  projectCount?: number;
  /** Projects shared with this account; with none of its own, "I have one" opens them. */
  sharedProjectCount?: number;
  selectedGoal?: LokiProject["topGoal"];
  onRemoveProject?: (name: string) => void;
  onOpenProjects?: () => void;
  dispatchHonesty?: ExecutorHonestyLabel | null;
  /** Openers belong on an empty thread. Mid-conversation they re-offer a
   *  decision already made, and on a phone they ate a third of the transcript. */
  showStarters?: boolean;
  /** Where the draft is mirrored so a discarded tab gives it back (see
   *  lib/loki/draft.ts). Omit and the draft lives in memory only. */
  draftKey?: string;
  /** Take the next message while a turn runs (the workspace queues it). */
  queue?: boolean;
  /** Start a hands-free voice conversation. Omit to hide the Talk button. */
  onTalk?: () => void;
  /** Context that rides with the next message (a conversation carried in from
   *  the owner's site). Shown by the workspace, attached here, once. */
  context?: SiteContext | null;
  onContextUsed?: () => void;
  /** Bumped by "New chat": empty the box and put the cursor in it. The
   *  workspace clears the stored draft itself, before the key moves. */
  freshRequest?: number;
}) {
  const [text, setTextState] = useState(defaultText);
  // Restore once, on the client, after the server-rendered empty box: reading
  // storage in the initializer would hydrate a different value than the
  // server sent. A prefill (defaultText) is a deliberate newer intent and
  // wins over whatever was left behind.
  // A draft from another day, until it is edited, cleared or sent on purpose
  // (R37): one left overnight must not go out on a stray Enter.
  const [oldDraft, setOldDraft] = useState<{ at: number | null; asked: boolean } | null>(null);
  useEffect(() => {
    if (!draftKey || defaultText || context) return;
    const saved = readLokiDraft(draftKey);
    const at = lokiDraftWrittenAt(draftKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOldDraft(saved && isOldDraft(at, Date.now()) ? { at, asked: false } : null);
    if (saved) setTextState(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  const setText = (next: string) => {
    setTextState(next);
    setOldDraft(null);
    if (draftKey) writeLokiDraft(draftKey, next);
  };
  const [model, setModel] = useState<string | undefined>(undefined);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [appliedFresh, setAppliedFresh] = useState(freshRequest);
  if (freshRequest !== appliedFresh) {
    setAppliedFresh(freshRequest);
    setTextState("");
    setOldDraft(null);
  }
  useEffect(() => {
    if (freshRequest > 0) textareaRef.current?.focus();
  }, [freshRequest]);

  const scopedProject = selectedProjects.length === 1 ? selectedProjects[0] : null;
  const allChips = composerChips({
    projectCount,
    sharedProjectCount,
    selectedProjects,
    selectedGoal,
  });
  // Starters belong on an empty thread. Mid-conversation the project chips
  // (Move forward / Review / Fix tests) stay one tap away on wider screens, but
  // on a phone they were a full row taken from the transcript every turn.
  // With projects and none chosen, the empty chat's rows ("Build next") are
  // the openers and the Project button is the scope: three generic chips over
  // the box said the same things a third time (owner, 2026-10-21). With no
  // project yet, "New project" / "Import" are the way in, so they stay.
  const chips = selectedProjects.length > 0 || (showStarters && projectCount === 0) ? allChips : [];
  const chipsPhoneHidden = !showStarters;

  // The carried-in context goes with the first message, then is spent.
  const sendWith = (
    t: string,
    choice: ModelChoice,
    attachments: Attachment[],
    opts?: { chatOnly?: boolean },
  ) => {
    if (!context) return onSend(t, choice, attachments, opts);
    // Nothing typed means "go on with that conversation": an answer here,
    // not a work order for a builder. Typed words are classified as usual.
    const typed = t.trim();
    onSend(typed || context.ask, choice, [...attachments, context.attachment], {
      ...opts,
      ...(typed ? {} : { chatOnly: true }),
    });
    onContextUsed?.();
  };

  const runChip = (chip: LokiComposerChip) => {
    if (disabled || sending) return;
    if (chip.kind === "open_projects") return onOpenProjects?.();
    if (chip.kind === "href") return;
    const prompt = fillSuggestedAction(chip.template ?? "", scopedProject);
    if (!prompt) return;
    if (chip.kind === "prefill") {
      setText(prompt);
      textareaRef.current?.focus();
      return;
    }
    sendWith(prompt, model ? { model } : {}, [], chip.chatOnly ? { chatOnly: true } : undefined);
  };

  const placeholder = context
    ? "What should Loki do with this?"
    : scopedProject
      ? `Ask, or send work to ${projectTitle({ name: scopedProject })}…`
      : selectedProjects.length > 1
        ? `Ask, or send work to ${selectedProjects.length} projects…`
        : projectCount === 0
          ? "Name a new project, or ask anything…"
          : "Ask anything, or send work to a project…";

  // Only when it has something in it. The old scope row reserved 28px of a
  // phone screen to display nothing.
  const offersProjectButton =
    selectedProjects.length === 0 &&
    projectCount > 0 &&
    Boolean(onOpenProjects) &&
    (Boolean(text.trim()) || !chips.some((c) => c.kind === "open_projects"));
  const showScopeRow = selectedProjects.length > 0 || offersProjectButton;

  // With a conversation carried in, the one useful opener is to go on with it.
  const suggestions = context ? (
    !text.trim() && (
      <div className="ui-loki-suggest-row ui-scroll-fade-right">
        <button
          type="button"
          className="ui-loki-suggest-chip ui-loki-suggest-chip-primary"
          disabled={disabled || sending}
          onClick={() => sendWith("", model ? { model } : {}, [])}
        >
          Take it from here
        </button>
      </div>
    )
  ) : !text.trim() && chips.length > 0 ? (
    <div
      className={
        chipsPhoneHidden
          ? "ui-loki-suggest-row ui-scroll-fade-right max-md:hidden"
          : "ui-loki-suggest-row ui-scroll-fade-right"
      }
    >
      {chips.map((chip) => {
        const title =
          chip.kind === "href"
            ? chip.label
            : chip.kind === "open_projects"
              ? "Choose a project"
              : fillSuggestedAction(chip.template ?? "", scopedProject);
        return chip.kind === "href" && chip.href ? (
          <Link key={chip.id} href={chip.href} className="ui-loki-suggest-chip" title={title}>
            {chip.label}
          </Link>
        ) : (
          <button
            key={chip.id}
            type="button"
            className="ui-loki-suggest-chip"
            disabled={disabled || sending}
            onClick={() => runChip(chip)}
            title={title}
          >
            {chip.label}
          </button>
        );
      })}
    </div>
  ) : null;

  // Scope sits INLINE with attach / mic / model, not in a header row of its
  // own: on a phone that row was a whole line spent on one pill and a "+".
  // Tapping the pill opens the picker; the "+" is kept only from md up.
  const scope = showScopeRow ? (
    <>
      {offersProjectButton && (
        <button type="button" className="ui-loki-scope-btn" onClick={onOpenProjects}>
          <FolderKanban className="h-4 w-4" aria-hidden /> Project
        </button>
      )}
      {selectedProjects.map((project) => (
        <span key={project} className="ui-loki-scope-pill">
          {/* The whole pill is the button, dot and name: only the 27px name
              could be tapped (owner audit, 2026-11-12). The dot says whether
              work sent to it will run; its words are in the label. */}
          {onOpenProjects ? (
            <button
              type="button"
              className="ui-loki-scope-name"
              onClick={onOpenProjects}
              aria-label={`Choose project — now ${projectTitle({ name: project })}${
                dispatchHonesty ? ` (${dispatchHonesty.label})` : ""
              }`}
            >
              {dispatchHonesty && (
                <span
                  className={SCOPE_DOT[dispatchHonesty.kind]}
                  title={`${dispatchHonesty.label} — ${dispatchHonesty.title}`}
                  aria-hidden
                />
              )}
              <span className="truncate">{projectTitle({ name: project })}</span>
            </button>
          ) : (
            <>
              {dispatchHonesty && (
                <span
                  className={SCOPE_DOT[dispatchHonesty.kind]}
                  title={`${dispatchHonesty.label} — ${dispatchHonesty.title}`}
                  aria-label={dispatchHonesty.label}
                />
              )}
              <span className="truncate">{projectTitle({ name: project })}</span>
            </>
          )}
          {onRemoveProject && (
            <button
              type="button"
              className="ui-loki-scope-remove max-md:hidden"
              onClick={() => onRemoveProject(project)}
              aria-label={`Remove ${project}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {selectedProjects.length > 0 && onOpenProjects && (
        <button
          type="button"
          className="ui-loki-scope-add max-md:hidden"
          onClick={onOpenProjects}
          aria-label="Change project scope"
          title="Change project scope"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
    </>
  ) : null;

  const draftNote = oldDraft && text.trim() && (
    <div className="flex flex-wrap items-center gap-2 px-3 py-1 text-xs text-text-secondary">
      <span role="status">
        {oldDraft.at
          ? `Draft from ${formatViewerDateTime(new Date(oldDraft.at))}, not sent.`
          : "An older draft, not sent."}
        {oldDraft.asked && " Press send again to send it."}
      </span>
      <button type="button" className="ui-row-verb" onClick={() => setText("")}>
        Clear
      </button>
    </div>
  );

  return (
    <Composer
      value={text}
      onValueChange={setText}
      model={model}
      onModelChange={setModel}
      inputRef={textareaRef}
      placeholder={placeholder}
      disabled={disabled}
      sending={sending}
      onStop={onStop}
      attachmentOnlyText={IMAGE_ONLY_DEFAULT}
      queue={queue}
      modelPicker
      above={draftNote || suggestions}
      tools={scope}
      trailing={
        <>
          {/* The mic beside send DICTATES into the box; Talk is a conversation
              — it listens, answers aloud, and listens again. */}
          {/* Empty box: the send slot IS Talk (the disabled send hides — see
              .ui-loki-talk in globals.css). One primary control, not a white
              "Talk" pill outshining a grey send arrow beside it. */}
          {onTalk && !text.trim() && !context && (
            <button
              type="button"
              className="ui-loki-talk"
              onClick={onTalk}
              disabled={disabled}
              // Its name on the button: two unlabelled sound icons side by side
              // (this and the dictation mic) could not be told apart (owner,
              // 2026-11-12). The mic types your words; Talk is a conversation.
              aria-label="Talk to Loki out loud"
              title="Talk to Loki out loud — it answers and listens again"
            >
              <AudioLines className="h-5 w-5" aria-hidden />
              <span>Talk</span>
            </button>
          )}
        </>
      }
      onSend={(outgoing, choice, attachments) => {
        if (oldDraft && !oldDraft.asked) {
          setOldDraft({ ...oldDraft, asked: true });
          return false;
        }
        setOldDraft(null);
        sendWith(outgoing, choice, attachments);
      }}
    />
  );
}
