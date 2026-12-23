"use client";

import { useEffect } from "react";
import { AlertCircle } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { EmptyState } from "@/components/ui/empty-state";

/** Route error for a private page: the shell, a plain sentence, and Try again. */
export function PersonalRouteError({
  title,
  error,
  reset,
}: {
  title: string;
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(`[${title}/error] caught:`, error);
  }, [title, error]);

  return (
    <PageLayout title={title}>
      <EmptyState
        icon={AlertCircle}
        title="This page didn’t load."
        action={
          <button type="button" onClick={reset} className="ui-btn-secondary min-h-11">
            Try again
          </button>
        }
      />
    </PageLayout>
  );
}
