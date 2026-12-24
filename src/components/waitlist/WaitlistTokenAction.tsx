"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthHeading, AuthSubmitButton } from "@/components/auth/AuthShell";
import { WAITLIST_COPY as COPY } from "@/config/waitlist";
import { postJson } from "@/lib/api/fetch";
import { ROUTES } from "@/config/auth";
import { forgetVisitor, rememberVisitor } from "@/lib/visitor-memory";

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
      <>
        <AuthHeading title={COPY.missingTokenTitle} description={COPY.missingTokenBody} />
        <div className="ui-auth-ways">
          <Link href="/waitlist" className="ui-auth-submit-btn ui-auth-way">
            Join the waitlist
          </Link>
          <Link href={ROUTES.SIGN_IN} className="ui-auth-secondary-btn ui-auth-way">
            Sign in
          </Link>
        </div>
      </>
    );
  }

  async function go() {
    setError("");
    setState("busy");
    try {
      const res = await postJson(`/api/waitlist/${action}`, { token });
      if (res.ok) {
        // The landing says "You're on the list" here instead of asking again.
        if (action === "confirm") rememberVisitor("listed");
        else forgetVisitor();
        return setState("done");
      }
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
      <>
        <AuthHeading title={words.doneTitle} description={words.doneBody} />
        <div className="ui-auth-ways">
          <Link href="/" className="ui-auth-submit-btn ui-auth-way">
            Back to Loki
          </Link>
        </div>
      </>
    );
  }

  if (state === "failed") {
    return (
      <>
        <AuthHeading title={COPY.confirmFailedTitle} description={COPY.confirmFailedBody} />
        <div className="ui-auth-ways">
          <Link href="/waitlist" className="ui-auth-submit-btn ui-auth-way">
            {COPY.joinAgain}
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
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
    </>
  );
}
