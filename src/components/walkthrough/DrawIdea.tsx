"use client";

import { useState } from "react";
import type { WalkthroughResponse } from "@/app/api/v1/projects/[id]/walkthrough/route";
import { WALK_COPY as C } from "@/config/walkthrough";
import { BRIEF_MAX, BRIEF_MIN } from "@/lib/walkthrough/draft";
import type { WalkthroughLoad } from "@/lib/walkthrough/load";

const I = C.idea;

/**
 * A project with no code yet: the person says what they want to make and it
 * is drawn as screens (src/lib/walkthrough/draft.ts). One box, one button.
 */
export function DrawIdea({
  projectId,
  brief,
  onDrawn,
}: {
  projectId: string;
  brief: string;
  onDrawn: (next: WalkthroughLoad) => void;
}) {
  const [words, setWords] = useState(brief);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const short = words.trim().length < BRIEF_MIN;

  const draw = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/walkthrough`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief: words.trim() }),
      });
      const body = (await res.json().catch(() => null)) as
        (WalkthroughResponse & { error?: string }) | null;
      if (!res.ok || !body?.walkthrough) return setFailed(body?.error ?? I.failed);
      onDrawn(body.walkthrough);
    } catch {
      setFailed(I.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-2"
      data-draw-idea
      onSubmit={(e) => {
        e.preventDefault();
        if (!short && !busy) void draw();
      }}
    >
      <label htmlFor="draw-idea-words" className="text-text-primary text-sm font-medium">
        {I.label}
      </label>
      <textarea
        id="draw-idea-words"
        value={words}
        onChange={(e) => setWords(e.target.value)}
        maxLength={BRIEF_MAX}
        rows={5}
        placeholder={I.placeholder}
        disabled={busy}
        className="ui-assist-input w-full text-base"
      />
      {busy ? (
        <p className="text-text-secondary text-sm" role="status">
          {I.drawing}
        </p>
      ) : (
        <p className="text-text-tertiary text-xs">{I.tooShort}</p>
      )}
      <button type="submit" disabled={short || busy} className="ui-btn-primary self-start">
        {I.draw}
      </button>
      {failed && (
        <p role="alert" className="text-status-negative text-sm">
          {failed}
        </p>
      )}
    </form>
  );
}
