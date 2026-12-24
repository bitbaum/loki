"use client";

import { useEffect, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { canRunAgain, runAgain, type WorkToRepeat } from "@/lib/run-again";
import { useDispatchLiveStatus } from "@/hooks/use-dispatch-live-status";
import type { StatusTone } from "@/lib/constants/statuses";
import type { ActivityEvent } from "@/lib/activity-events";
import { projectTitle } from "@/lib/project-display";

/**
 * Run the failed work again, from the page where you found out it failed.
 *
 * This replaces a link that said "Retry from Control" and did not retry. It
 * navigated to /control, where the Attention bar's retry acts on
 * `pending_commands` — a different table from the `orchestration_runs` this
 * feed shows. So the failure you clicked from was frequently not in that list
 * at all, and the button was a promise the app could not keep.
 *
 * What it does instead is what the words say: POST the same project + the same
 * instruction back through /api/inject (the identical path Control and Loki
 * dispatch on), then poll the real lifecycle so "queued behind an offline
 * builder" never looks like "running".
 */
export type RetryNote = { tone: StatusTone; text: string };

export function ActivityRetryButton({
  event,
  label = "Run again",
  onNote,
}: {
  event: ActivityEvent;
  /** The resting word. A grouped row names the one run it resends. */
  label?: string;
  /** Where the state line goes, so a phone (which never shows a title
   *  tooltip) can read why a retry failed. */
  onNote?: (note: RetryNote | null) => void;
}) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [commandId, setCommandId] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const live = useDispatchLiveStatus(commandId, runId);

  const work: WorkToRepeat = {
    projectKey: event.projectKey,
    intent: event.intentId,
    task: event.ask?.task ?? "",
  };
  // Work whose text was never recorded cannot be replayed: offering the button
  // anyway would be the same broken promise in a new place.
  const canRetry = !event.isLocalChat && canRunAgain(work);

  const run = async () => {
    setState("sending");
    setMessage(null);
    const answer = await runAgain(work);
    if (!answer.sent) {
      setState("error");
      setMessage(answer.message);
      return;
    }
    setCommandId(answer.commandId);
    setRunId(answer.runId);
    setState("sent");
    // A queue with no live builder is the case people most need told.
    if (answer.message) setMessage(answer.message);
  };

  // Errors and refusals come from the POST itself. Once a dispatch is
  // accepted the polled lifecycle is more current than the message stamped at
  // accept time, so it takes over — same tone vocabulary the Loki transcript,
  // the terminal composer and the prompt Run modal already render, because a
  // retry watched from Activity is the same dispatch watched from anywhere.
  const note: RetryNote | null =
    state === "error" && message
      ? { tone: "warning", text: message }
      : state === "sent" && live
        ? { tone: live.tone, text: live.detail ? `${live.label} — ${live.detail}` : live.label }
        : state === "sent"
          ? { tone: "neutral", text: message ?? "Checking status…" }
          : null;

  // The row shows the note as its grey line (NeedsYouRow). A title alone was a
  // dead end on a phone: "Try again" with no reason (2026-11-12).
  const noteKey = note ? `${note.tone}:${note.text}` : "";
  useEffect(() => {
    onNote?.(note);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the note's content
  }, [noteKey]);

  if (!canRetry) return null;

  // At the end of a list row: one small button whose word is the state —
  // "Run again", "Sending…", "Sent", "Running", "Try again".
  const word =
    state === "sending"
      ? "Sending…"
      : state === "error"
        ? "Try again"
        : state === "sent"
          ? live?.status === "failed"
            ? "Try again"
            : live?.status === "working" || live?.status === "delivered"
              ? "Running"
              : live?.terminal
                ? "Done"
                : "Sent"
          : label;
  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={state === "sending" || (state === "sent" && live?.status !== "failed")}
      title={note?.text}
      aria-label={`${word}: ${projectTitle({ name: event.projectKey })}`}
      className="ui-row-verb max-w-44"
    >
      {state === "sending" ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      ) : state === "idle" || state === "error" ? (
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
      ) : null}
      <span className="truncate">{word}</span>
    </button>
  );
}
