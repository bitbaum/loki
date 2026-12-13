"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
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
    <main className="ui-auth-main">
      <div className="ui-auth-container">
        <h1 className="sr-only">Something went wrong</h1>
        <EmptyState
          icon={AlertCircle}
          title="Something went wrong on our side."
          size="lg"
          action={
            <button type="button" onClick={reset} className="ui-btn-secondary min-h-11">
              Try again
            </button>
          }
        />
        <p className="mt-4 flex justify-center text-sm">
          <a
            href="/support"
            className="ui-auth-hint-link inline-flex min-h-11 items-center"
            onClick={(event) => {
              event.preventDefault();
              openFeedback(() => router.push("/support"));
            }}
          >
            Still broken? Tell us
          </a>
        </p>
      </div>
    </main>
  );
}
