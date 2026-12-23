"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard, AuthHeading, AuthSubmitButton } from "@/components/auth/AuthShell";
import { WAITLIST_COPY as COPY } from "@/config/waitlist";
import { postJson } from "@/lib/api/fetch";

type Action = "confirm" | "leave";

const WORDS: Record<
  Action,
  { title: string; body: string; button: string; doneTitle: string; doneBody: string }
> = {
  confirm: {
    title: COPY.confirmTitle,
    body: COPY.confirmBody,
    button: COPY.confirmButton,
    doneTitle: COPY.confirmedTitle,
    doneBody: COPY.confirmedBody,
  },
  leave: {
    title: COPY.leaveTitle,
    body: COPY.leaveBody,
    button: COPY.leaveButton,
    doneTitle: COPY.leftTitle,
    doneBody: COPY.leftBody,
  },
};

/**
 * The page an emailed waitlist link opens: one button, which does the thing.
 * A GET never acts, so a mail scanner that fetches the link cannot confirm or
 * delete on the person's behalf.
 */
export function WaitlistTokenAction({ action, token }: { action: Action; token: string | null }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle");
  const [error, setError] = useState("");
  const words = WORDS[action];

  if (!token) {
    return (
      <AuthCard>
        <AuthHeading title={COPY.missingTokenTitle} description={COPY.missingTokenBody} />
      </AuthCard>
    );
  }

  async function go() {
    setError("");
    setState("busy");
    try {
      const res = await postJson(`/api/waitlist/${action}`, { token });
      if (res.ok) return setState("done");
      if (res.status === 404 || res.status === 400) return setState("failed");
      setError("That didn't go through. Please try again.");
      setState("idle");
    } catch {
      setError("That didn't go through. Check your connection and try again.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <AuthCard>
        <AuthHeading title={words.doneTitle} description={words.doneBody} />
        <p className="ui-auth-hint">
          <Link href="/" className="ui-auth-hint-link">
            Back to Loki
          </Link>
        </p>
      </AuthCard>
    );
  }

  if (state === "failed") {
    return (
      <AuthCard>
        <AuthHeading title={COPY.confirmFailedTitle} description={COPY.confirmFailedBody} />
        <p className="ui-auth-hint">
          <Link href="/waitlist" className="ui-auth-hint-link">
            {COPY.joinAgain}
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <AuthHeading title={words.title} description={words.body} />
      {error && (
        <p role="alert" className="ui-error">
          {error}
        </p>
      )}
      <AuthSubmitButton
        onClick={go}
        loading={state === "busy"}
        label={words.button}
        loadingLabel="One moment…"
      />
      {action === "leave" && <p className="ui-auth-hint mt-3 text-center">{COPY.leaveNote}</p>}
    </AuthCard>
  );
}
