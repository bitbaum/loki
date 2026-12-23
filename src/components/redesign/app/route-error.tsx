"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageLayout } from "@/components/ui/page-layout";
import { openFeedback } from "@/lib/open-feedback";

/**
 * A signed-in page that failed to load: the shell stays, one sentence, and
 * the way forward on the same screen. The error's own text stays in the log.
 */
export function AppRouteError({
  title,
  error,
  reset,
}: {
  title: string;
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    if (typeof window === "undefined") return;
    fetch("/api/debug-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        digest: error.digest,
        message: error.message,
        path: window.location.pathname,
        source: "app-error-boundary",
      }),
      keepalive: true,
    }).catch(() => {
      /* the log is for later; the person still needs the retry */
    });
  }, [error]);

  return (
    <PageLayout title={title}>
      <EmptyState
        icon={AlertCircle}
        title="This page didn't load."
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
    </PageLayout>
  );
}
