"use client";

import { useState } from "react";
import { AuthCard, AuthFooterLink, AuthHeading } from "@/components/auth/AuthShell";

/** One button that stops one kind of mail, for a person who may not be signed in. */
export function StopMail({ token, what }: { token: string | null; what: string | null }) {
  const [state, setState] = useState<"ask" | "saving" | "done" | "failed">("ask");

  if (!token || !what) {
    return (
      <>
        <AuthHeading
          title="This link is not complete"
          description="Open it again from the mail, or choose your mails in Settings."
        />
        <AuthFooterLink href="/settings?tab=notifications">Open Settings</AuthFooterLink>
      </>
    );
  }
  if (state === "done") {
    return (
      <>
        <AuthHeading
          title="Stopped"
          description={`You get no more ${what}. You can turn them on again in Settings.`}
        />
        <AuthFooterLink href="/settings?tab=notifications">Open Settings</AuthFooterLink>
      </>
    );
  }

  async function stop() {
    setState("saving");
    try {
      const res = await fetch(`/api/unsubscribe?token=${encodeURIComponent(token!)}`, {
        method: "POST",
      });
      setState(res.ok ? "done" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <AuthHeading
        title="Stop these emails?"
        description={`Loki sends you no more ${what}. Sign-in mails and receipts still come.`}
      />
      <AuthCard>
        {state === "failed" && (
          <p className="ui-error" role="alert">
            Nothing was changed. Check your connection and press again.
          </p>
        )}
        <button
          type="button"
          onClick={() => void stop()}
          disabled={state === "saving"}
          className="ui-auth-submit-btn"
        >
          {state === "saving" ? "Stopping…" : "Stop these emails"}
        </button>
      </AuthCard>
    </>
  );
}
