"use client";

/** The last rung of the ladder: the site becomes a repository of its own (R945). */
import { useState } from "react";
import Link from "next/link";
import { GitBranch, Loader2 } from "lucide-react";
import { FIRST_SITE_COPY as C } from "@/config/first-site";
import { LinkGithubButton } from "@/components/onboarding/LinkGithubButton";

export function SiteGraduate({
  endpoint,
  returnTo,
  repo = null,
  onMade,
}: {
  /** The route that makes the repository; `{ database }` in, `{ repoUrl }` out. */
  endpoint: string;
  /** Where GitHub's sign-in comes back to. */
  returnTo: string;
  repo?: { url: string } | null;
  onMade?: () => void;
}) {
  const [database, setDatabase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(repo?.url ?? null);
  const [needsGithub, setNeedsGithub] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setProblem(null);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ database }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      repoUrl?: string;
      error?: string;
      code?: string;
    } | null;
    setBusy(false);
    if (res?.ok && body?.repoUrl) {
      setMade(body.repoUrl);
      return onMade?.();
    }
    if (body?.code === "needs-github") setNeedsGithub(true);
    setProblem(body?.code === "needs-github" ? C.needGithub : (body?.error ?? C.noModel));
  };

  return (
    <section
      className="ui-card-shell flex flex-col gap-3 p-4 sm:p-5"
      data-site-graduate={made ? "done" : "ready"}
    >
      <h2 className="text-text-primary flex items-center gap-2 text-base font-semibold">
        <GitBranch className="h-4 w-4" aria-hidden />
        {made ? C.graduated : C.graduateTitle}
      </h2>
      <p className="text-text-secondary max-w-prose text-sm">
        {made ? C.graduatedLead : C.graduateLead}
      </p>
      {made ? (
        <div className="flex flex-wrap gap-2">
          <a href={made} target="_blank" rel="noopener noreferrer" className="ui-btn-primary">
            {C.openRepo}
          </a>
          <Link href={`/projects`} className="ui-btn-secondary">
            {C.openProject}
          </Link>
        </div>
      ) : (
        <>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={database}
              onChange={(e) => setDatabase(e.target.checked)}
              className="mt-1"
            />
            <span>
              <span className="text-text-primary">{C.graduateDb}</span>
              <span className="text-text-tertiary block text-xs">{C.graduateDbHint}</span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void go()}
              disabled={busy}
              className="ui-btn-secondary gap-2"
              data-site-graduate-go
            >
              {busy && <Loader2 className="ui-spinner-sm" aria-hidden />}
              {busy ? C.graduating : C.graduateGo}
            </button>
            {needsGithub && <LinkGithubButton size="sm" callbackUrl={returnTo} />}
          </div>
          {problem && (
            <p role="alert" className="text-status-negative text-sm">
              {problem}
            </p>
          )}
        </>
      )}
    </section>
  );
}
