"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { AuthCard } from "@/components/auth/AuthShell";
import { getLokiDesktop } from "@/components/desktop/types";
import { MACHINES_COPY } from "@/config/machines";

const C = MACHINES_COPY.add.window;
const never = () => () => {};
const canAsk = () => typeof getLokiDesktop()?.connectInBrowser === "function";

/**
 * Signing in inside Loki Desktop: the browser, where this person is signed in
 * already, says yes for them. The forms stay one press away, and are all
 * there is in a browser and in a Loki Desktop too old to ask.
 */
export function DesktopSignIn({ children }: { children: ReactNode }) {
  const inDesktop = useSyncExternalStore(never, canAsk, () => false);
  const [forms, setForms] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!inDesktop || forms) return <>{children}</>;

  const ask = async () => {
    setAsking(true);
    setError(null);
    const answer = await getLokiDesktop()?.connectInBrowser?.().catch(() => null);
    // Added: Loki Desktop opens the signed-in page itself. Asked again: the
    // newer ask answers.
    if (answer?.ok || answer?.error === "again") return;
    setAsking(false);
    setError(answer?.error ?? C.failed);
  };

  return (
    <AuthCard>
      <div className="space-y-3">
        <p className="ui-auth-body" role="status">
          {asking ? C.waiting : C.body}
        </p>
        <button
          type="button"
          className={asking ? "ui-auth-secondary-btn w-full" : "ui-auth-submit-btn w-full"}
          onClick={() => void ask()}
        >
          {asking ? C.again : C.button}
        </button>
        {error && (
          <p role="alert" className="ui-error">
            {error}
          </p>
        )}
        <button type="button" className="ui-auth-hint-link" onClick={() => setForms(true)}>
          {C.forms}
        </button>
      </div>
    </AuthCard>
  );
}
