"use client";

import { useState } from "react";
import Link from "next/link";
import { postJson } from "@/lib/api/fetch";
import { PRD_COPY } from "@/config/prd-copy";
import { PrdWords } from "./PrdWords";
import { useDispatchLiveStatus } from "@/hooks/use-dispatch-live-status";
import { noteDelivery } from "@/lib/message-delivery";
import { GO_ON_NOTE, PAUSE_NOTE, PRD_NOTE_MAX, STOP_NOTE, ownerNote } from "@/lib/prd/controls";

/**
 * Watch, send a note, ask it to stop: the controls of one build session, on
 * the PRD page (redesign PRD 0A.5). The same on a phone and a computer, and
 * the same wherever the session runs: the words are queued for the machine
 * that holds the work.
 */
export function PrdSessionControls({
  tab,
  channel = null,
  href,
  paused = false,
  canPause = true,
}: {
  tab: string;
  /** The machine it is on, when known. */
  channel?: string | null;
  /** The session's own terminal, on its machine. */
  href: string;
  /** Only a build Loki started can be paused: the pause is kept on its run. */
  canPause?: boolean;
  /** Its owner has paused it: the control offered is "Go on". */
  paused?: boolean;
}) {
  const copy = PRD_COPY.controls;
  const [note, setNote] = useState("");
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; what: string; words: string; commandId: string | null }
    | { kind: "failed"; why: string }
  >({ kind: "idle" });

  // Loki's yes is "sent" and no more; the machine's record says the rest (R43).
  const sent = state.kind === "sent" ? state : null;
  const delivery = noteDelivery(useDispatchLiveStatus(sent?.commandId ?? null, null));
  const lost = delivery.state === "not-delivered" || delivery.state === "unconfirmed";

  const send = async (words: string, what: string) => {
    setState({ kind: "sending" });
    try {
      const res = await postJson("/api/control/tab-inject", {
        tab,
        prompt: words,
        ...(channel ? { channel } : {}),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        commandId?: string;
      } | null;
      if (!res.ok) return setState({ kind: "failed", why: body?.error ?? copy.failed });
      setState({ kind: "sent", what, words, commandId: body?.commandId ?? null });
      setNote("");
    } catch {
      setState({ kind: "failed", why: copy.failed });
    }
  };
  const busy = state.kind === "sending";
  // What the page was given, until a tap here changes it.
  const [pausedNow, setPausedNow] = useState(paused);

  /**
   * Pause: recorded on the build first (so the watchdog leaves it alone),
   * then the session is told. Go on: the record is cleared first, then the
   * session is told. If the record cannot be written, nothing is sent.
   */
  const setPaused = async (pause: boolean) => {
    setState({ kind: "sending" });
    try {
      const res = await postJson("/api/control/prd-build", {
        tab,
        action: pause ? "pause" : "go-on",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        return setState({ kind: "failed", why: body?.error ?? copy.pauseFailed });
      }
    } catch {
      return setState({ kind: "failed", why: copy.pauseFailed });
    }
    setPausedNow(pause);
    await send(pause ? PAUSE_NOTE : GO_ON_NOTE, pause ? copy.pauseSent : copy.goOnSent);
  };

  return (
    <div className="ui-prd-controls">
      <div className="flex flex-wrap gap-2">
        <Link href={href} className="ui-btn-secondary min-h-11">
          {copy.watch}
        </Link>
        {canPause && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => void setPaused(!pausedNow)}
          >
            {pausedNow ? copy.goOn : copy.pause}
          </button>
        )}
        <button
          type="button"
          className="ui-btn-ghost min-h-11"
          disabled={busy}
          onClick={() => void send(STOP_NOTE, copy.stopSent)}
        >
          {copy.stop}
        </button>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) void send(ownerNote(note), copy.noteSent);
        }}
      >
        <PrdWords
          label={copy.noteLabel}
          rows={2}
          value={note}
          maxLength={PRD_NOTE_MAX}
          onValueChange={setNote}
          placeholder={copy.notePlaceholder}
        />
        <button
          type="submit"
          className="ui-btn-secondary min-h-11 self-start"
          disabled={busy || !note.trim()}
        >
          {busy ? copy.sending : copy.sendNote}
        </button>
      </form>
      {sent && (
        <div className="ui-prd-note flex flex-wrap items-center gap-2" role="status">
          <span>{sent.commandId ? delivery.words : copy.sent}</span>
          {!lost && <span>{sent.what}</span>}
          {lost && (
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => void send(sent.words, sent.what)}
            >
              {copy.again}
            </button>
          )}
        </div>
      )}
      {state.kind === "failed" && (
        <p className="ui-prd-note text-status-negative" role="alert">
          {state.why}
        </p>
      )}
    </div>
  );
}

/**
 * Pause every session of this PRD's build, or say go on (R5.3). Recorded on
 * the builds first, all at once, so nothing is resumed and nothing new starts;
 * then each session is told.
 */
export function PrdPauseAll({
  slug,
  project,
  paused,
  onChanged,
}: {
  slug: string;
  /** The project whose sessions build it. */
  project: string;
  paused: boolean;
  onChanged?: () => void;
}) {
  const copy = PRD_COPY.controls;
  const [state, setState] = useState<{ busy?: boolean; said?: string; failed?: string }>({});
  const act = async () => {
    setState({ busy: true });
    try {
      const res = await postJson("/api/control/prd-build", {
        slug,
        project,
        action: paused ? "go-on" : "pause",
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        tabs?: string[];
      } | null;
      if (!res.ok) return setState({ failed: body?.error ?? copy.pauseFailed });
      const prompt = paused ? GO_ON_NOTE : PAUSE_NOTE;
      const told = await Promise.all(
        (body?.tabs ?? []).map((tab) => postJson("/api/control/tab-inject", { tab, prompt })),
      );
      // The pause is kept either way; a session that could not be told is said.
      if (told.some((r) => !r.ok)) setState({ failed: copy.someNotTold });
      else setState({ said: paused ? copy.allGoOn : copy.allPaused });
      onChanged?.();
    } catch {
      setState({ failed: copy.pauseFailed });
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="ui-btn-secondary min-h-11 self-start"
        disabled={state.busy}
        onClick={() => void act()}
      >
        {paused ? copy.goOnAll : copy.pauseAll}
      </button>
      {state.said && (
        <p className="ui-prd-note" role="status">
          {state.said}
        </p>
      )}
      {state.failed && (
        <p className="ui-prd-note text-status-negative" role="alert">
          {state.failed}
        </p>
      )}
    </div>
  );
}
