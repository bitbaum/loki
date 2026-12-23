"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AuthHeading } from "@/components/auth/AuthShell";
import { PublicSurface } from "@/components/public/PublicSurface";
import { openFeedback } from "@/lib/open-feedback";

/**
 * A public page that failed to draw (redesign PRD 6.1.1, sheets `v5-error-*`).
 * Without this file a failure outside the signed-in shell showed the
 * framework's own bare page: no words of ours, no way on.
 *
 * What happened in one sentence, the button that may fix it, and a way to
 * tell us. The error's own text goes to the log, never to the person.
 */
export default function PublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    fetch("/api/debug-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        digest: error.digest,
        message: error.message,
        path: window.location.pathname,
        source: "public-error-boundary",
      }),
      keepalive: true,
    }).catch(() => {
      /* never block the page on a logging failure */
    });
  }, [error]);

  return (
    <PublicSurface showNav={false} showMenu={false}>
      <main className="ui-auth-main">
        <div className="ui-auth-container">
          <AuthHeading
            title="Something went wrong on our side"
            description="Nothing you did. Try again in a moment."
          />
          <div className="ui-auth-ways">
            <button type="button" onClick={reset} className="ui-auth-submit-btn">
              Try again
            </button>
            {/* A full load: the page that failed may have left the app unwell. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="ui-auth-secondary-btn ui-auth-way">
              Go home
            </a>
          </div>
        </div>
        <p className="ui-auth-help">
          <a
            href="/support"
            className="ui-auth-hint-link"
            onClick={(event) => {
              event.preventDefault();
              openFeedback(() => router.push("/support"));
            }}
          >
            Still broken? Tell us
          </a>
        </p>
      </main>
    </PublicSurface>
  );
}
