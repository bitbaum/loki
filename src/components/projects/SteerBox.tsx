"use client";

import { useState } from "react";
import { ArrowUp, Loader2 } from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { MESSAGE_MAX_CHARS, tooLongMessage } from "@/lib/message-length";

/**
 * One sentence into the run, without opening Terminal: to the running agent,
 * or (`waiting`) into the task it will start with. The words stay in the box
 * until they are taken.
 */
export function SteerBox({
  tab,
  channel = null,
  waiting = false,
}: {
  tab: string;
  /** The machine the session is on, when known. */
  channel?: string | null;
  waiting?: boolean;
}) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const send = () => {
    const prompt = text.trim();
    if (!prompt || state === "sending") return;
    if (prompt.length > MESSAGE_MAX_CHARS) {
      setError(tooLongMessage(prompt.length));
      return;
    }
    setState("sending");
    setError(null);
    const sending = waiting
      ? postJson("/api/control/chat-send", { tab, text: prompt })
      : postJson("/api/control/tab-inject", { tab, prompt, ...(channel ? { channel } : {}) });
    sending
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { error?: string; blocked?: boolean };
        if (!res.ok) throw new Error(body.error ?? "That was not sent. Try again.");
        if (body.blocked)
          throw new Error("Someone is typing in that session — try again in a moment.");
        setText("");
        setState("sent");
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "Could not send");
        setState("idle");
      });
  };

  return (
    <div className="space-y-1">
      <form
        className="ui-watch-steer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            if (state === "sent") setState("idle");
          }}
          placeholder={
            waiting
              ? "Add something before it starts"
              : "Tell it something — “make the header green”"
          }
          aria-label={waiting ? "Add to the task before it starts" : "Tell the agent something"}
          className="ui-watch-steer-input"
        />
        <button
          type="submit"
          disabled={!text.trim() || state === "sending"}
          className="ui-btn-primary ui-btn-icon shrink-0"
          aria-label="Send to the agent"
        >
          {state === "sending" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </form>
      {state === "sent" && (
        <p className="text-xs text-text-secondary">
          {waiting ? "Added — it starts with this." : "Sent — it reads it at its next step."}
        </p>
      )}
      {error && (
        <p className="ui-error text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
