"use client";

/**
 * A first build that stopped, on its own page: why, and the one press that
 * writes the site again from the words it was asked for with. Before, the page
 * said the site "is here" and offered to put an empty page online.
 */
import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { FIRST_SITE_COPY as C } from "@/config/first-site";
import { postJson } from "@/lib/api/fetch";

export function SiteStopped({
  siteId,
  why,
  onStarted,
}: {
  siteId: string;
  /** Null when the steps above already say it. */
  why: string | null;
  onStarted: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const retry = async () => {
    setBusy(true);
    setProblem(null);
    const res = await postJson(`/api/sites/${siteId}/retry`, {}).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    if (res?.ok) await onStarted();
    else setProblem(body?.error ?? C.retryFailed);
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-3" data-site-stopped>
      {why && (
        <p role="alert" className="ui-callout-warning">
          {why}
        </p>
      )}
      <button
        type="button"
        onClick={() => void retry()}
        disabled={busy}
        className="ui-btn-primary min-h-11 w-full gap-2"
        data-site-retry
      >
        {busy ? (
          <Loader2 className="ui-spinner-sm" aria-hidden />
        ) : (
          <RotateCcw className="h-4 w-4" aria-hidden />
        )}
        {busy ? C.retrying : C.retry}
      </button>
      {problem && (
        <p role="alert" className="text-status-negative text-sm">
          {problem}
        </p>
      )}
    </div>
  );
}
