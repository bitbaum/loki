"use client";
/* eslint-disable @next/next/no-img-element -- Private, already-compressed browser evidence. */

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import type { DoneItem } from "@/lib/live-check/control";

/**
 * The proof that one item works on the live site (R40, R49, R52): what was
 * seen each time, with pictures, and the ways to look again. Loki opens the
 * pages an item names; everything else a person tries and says how it went.
 */
export function LiveProof({
  projectId,
  slug,
  done: { item, checks },
  saysWhy = true,
  onChecked,
}: {
  projectId: string;
  slug: string;
  done: DoneItem;
  /** Off where the item's status and tests stand beside it already. */
  saysWhy?: boolean;
  onChecked: () => void;
}) {
  const timeZone = useSessionTimeZone();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const [error, setError] = useState<string | null>(null);
  const url = `/api/v1/projects/${projectId}/prd/live`;

  const say = async (verdict: "look" | "works" | "broken", words?: string) => {
    setBusy(true);
    setError(null);
    const res = await postJson(url, { slug, item: item.id, verdict, words }).catch(() => null);
    const said = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(false);
    if (!res?.ok)
      return setError(said?.error ?? "That was not saved. Check your connection and try again.");
    setWrong("");
    onChecked();
  };

  return (
    <div className="flex flex-col gap-4">
      {saysWhy && <p>{item.reason}</p>}
      {saysWhy && item.tests && (
        <p className="text-sm text-text-secondary">How to try it: {item.tests}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="ui-btn-primary min-h-11"
          disabled={busy}
          onClick={() => void say("look")}
        >
          {busy ? "Looking…" : "Let Loki look now"}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void say("works")}
        >
          I tried it and it works
        </button>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (wrong.trim()) void say("broken", wrong.trim());
        }}
      >
        <DictationField
          label="What is wrong with it"
          value={wrong}
          onValueChange={setWrong}
          rows={2}
          maxLength={1000}
          voice={LOKI_VOICE}
        />
        <button
          type="submit"
          className="ui-btn-secondary min-h-11 self-start"
          disabled={busy || !wrong.trim()}
        >
          It is broken
        </button>
      </form>
      {error && (
        <p role="alert" className="ui-error">
          {error}
        </p>
      )}
      <p className="text-sm text-text-secondary">
        Loki looks without signing in, on a phone screen and a computer screen. What is behind a
        sign-in needs you.
      </p>
      {checks.map((check) => (
        <section key={check.id} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">
            {check.ok ? "Worked" : "Did not work"},{" "}
            {check.seenBy === "loki" ? "seen by Loki" : "tried by a person"},{" "}
            {formatViewerDateTime(check.at, timeZone)}
          </h3>
          {check.notes.map((note) => (
            <p key={note} className="break-words text-sm text-text-secondary">
              {note}
            </p>
          ))}
          <div className="flex flex-wrap gap-3">
            {check.pictures.map((at) => (
              <a key={at} href={`${url}/${check.id}?at=${at}`} target="_blank" rel="noreferrer">
                <img
                  src={`${url}/${check.id}?at=${at}`}
                  alt={`${item.title} on a ${at}`}
                  loading="lazy"
                  className="max-h-60 max-w-full object-contain"
                />
              </a>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
