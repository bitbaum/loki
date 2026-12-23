"use client";

import { useEffect } from "react";
import { AlertCircle, ListPlus, Pause, Play, X } from "lucide-react";
import { useOldDraft } from "@/components/composer/use-old-draft";
import { cn } from "@/lib/utils";
import { COMPOSER_HINT } from "@/config/control-labels";
import { Composer } from "@/components/composer/Composer";
import type { Attachment } from "@/components/loki/types";

/**
 * The project card's box: what the agent should work on next.
 *
 * It is chatkit's Composer (through Loki's wrapper), so the microphone, the
 * paperclip, a pasted screenshot and the keys behave as in every other box
 * in the fleet. Until 2026-11-15 it was a hand-made textarea with its own
 * MediaRecorder hook; that mic had no retry, no browser fallback and its own
 * vocabulary for failures. What stays here is Loki's: the queue button, the
 * per-project pause, the line that says what a send will do, and the
 * "send failed, your text is still here" banner.
 */
export function PromptInput({
  custom,
  sending,
  justSent,
  sendError,
  onClearSendError,
  placeholder,
  showQueue,
  autoContinueEnabled,
  statusLabel,
  onCustomChange,
  onCustomFocusChange,
  onSendCustom,
  draftWrittenAt = null,
  onEnqueue,
  onToggleAutoContinue,
}: {
  custom: string;
  sending: string | null;
  /** Transient "✓ Sent" confirmation. When justSent.id === "custom" within
   *  the recent window, the status line says so. */
  justSent?: { id: string; at: number } | null;
  /** Inline error banner shown above the input when the last send attempt
   *  failed. The draft text is preserved (custom state survives), so the user
   *  can retry from the same input. */
  sendError?: string | null;
  /** Dismiss the inline error banner. */
  onClearSendError?: () => void;
  placeholder: string;
  showQueue?: boolean;
  autoContinueEnabled?: boolean;
  statusLabel?: string;
  onCustomChange: (v: string) => void;
  onCustomFocusChange?: (f: boolean) => void;
  /** Send what is in the box, with whatever was attached. */
  onSendCustom: (attachments: Attachment[]) => Promise<boolean>;
  /** When words kept from an earlier visit were written (R37). */
  draftWrittenAt?: number | null;
  onEnqueue?: () => void;
  onToggleAutoContinue?: () => void;
}) {
  const age = useOldDraft(custom, () => onCustomChange(""));
  useEffect(() => {
    if (custom.trim()) age.restored(draftWrittenAt);
    // Once, for what was in the box when it opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const isComposing = custom.trim().length > 0;
  const status =
    justSent?.id === "custom"
      ? "Sent ✓"
      : (statusLabel ??
        (custom.trim()
          ? COMPOSER_HINT.enterSends
          : autoContinueEnabled === false
            ? COMPOSER_HINT.autoSendPaused
            : autoContinueEnabled === true && isComposing
              ? COMPOSER_HINT.autoSendWhileTyping
              : autoContinueEnabled === true
                ? COMPOSER_HINT.autoSendReady
                : ""));

  return (
    // Focus anywhere in the box (the words, the mic, the paperclip) counts as
    // composing, so automatic continuation waits while a person is mid-take.
    <div
      onFocus={() => onCustomFocusChange?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCustomFocusChange?.(false);
      }}
    >
      <Composer
        value={custom}
        onValueChange={(next) => {
          age.edited();
          onCustomChange(next);
        }}
        placeholder={placeholder}
        ariaLabel={placeholder}
        density="compact"
        sending={sending !== null}
        attachmentOnlyText="Look at the attached screenshot and fix what is wrong."
        onSend={(_text, _choice, attachments) => (age.hold() ? false : onSendCustom(attachments))}
        above={
          sendError ? (
            <div className="flex items-start gap-2 rounded-lg border border-status-negative/30 bg-status-negative-subtle px-3 py-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-negative" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-status-negative">Send failed</p>
                <p className="mt-0.5 truncate text-xs text-status-negative/80" title={sendError}>
                  {sendError}
                </p>
                <p className="mt-1 text-micro text-text-tertiary">
                  Your text is preserved below — fix the issue and tap Send again.
                </p>
              </div>
              {onClearSendError && (
                <button
                  type="button"
                  onClick={onClearSendError}
                  aria-label="Dismiss error"
                  className="ui-icon-action shrink-0 hover:text-text-primary"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ) : (
            age.note
          )
        }
        tools={
          <>
            {onToggleAutoContinue && typeof autoContinueEnabled === "boolean" && (
              <button
                type="button"
                onClick={onToggleAutoContinue}
                title={
                  autoContinueEnabled
                    ? "Pause automatic continuation for this project"
                    : "Allow automatic continuation for this project"
                }
                aria-label={
                  autoContinueEnabled
                    ? "Pause automatic continuation for this project"
                    : "Allow automatic continuation for this project"
                }
                className={cn(
                  "shrink-0 ui-tap-icon inline-flex items-center justify-center rounded-md p-1 transition-colors",
                  autoContinueEnabled
                    ? "text-text-muted hover:bg-surface-overlay hover:text-text-secondary"
                    : "text-accent-text hover:bg-surface-overlay",
                )}
              >
                {autoContinueEnabled ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {showQueue && onEnqueue && (
              <button
                type="button"
                onClick={onEnqueue}
                // The prompt queue persists TEXT, so it takes words only; a
                // screenshot goes with Send.
                disabled={!custom.trim() || sending !== null}
                title="Queue for later (sends immediately if this project is idle)"
                aria-label="Queue for later"
                className="ui-btn-icon shrink-0 disabled:pointer-events-none disabled:opacity-25"
              >
                <ListPlus className="h-3.5 w-3.5" />
              </button>
            )}
          </>
        }
        footer={
          status ? (
            <p
              className={cn(
                "px-1 text-xs",
                justSent?.id === "custom" ? "text-status-positive" : "text-text-muted",
              )}
              role="status"
            >
              {status}
            </p>
          ) : null
        }
      />
    </div>
  );
}
