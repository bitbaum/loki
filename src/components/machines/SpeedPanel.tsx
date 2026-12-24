"use client";

import { useState } from "react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { projectTitle } from "@/lib/project-display";
import { usePoll } from "@/hooks/use-poll";
import { span } from "@/lib/analyzer/findings";
import type { AnalysisResponse } from "@/app/api/compute/analysis/route";
import { WhereFrom } from "@/components/ui/where-from";
import { Findings } from "./SpeedFindings";
import { SPEED_COPY as C } from "@/config/speed";
import { LinkGithubButton } from "@/components/onboarding/LinkGithubButton";

const REMEMBER = "loki.speed.project";

/**
 * Compute → Speed: where one project's shipping time went, worst first
 * (lib/analyzer; PRD compute-continuity R925).
 *
 * One figure at the top, the share of run time that ended with no result.
 * Under it each finding as a sentence with what it cost and the fix; the
 * reasoning and the changes behind it open in place.
 */
export function SpeedPanel() {
  // The project looked at last is the one opened next.
  const [project, setProjectState] = useState<string | null>(() =>
    typeof window === "undefined"
      ? null
      : // A link from a project's own page names it.
        (new URLSearchParams(window.location.search).get("project") ??
        window.localStorage.getItem(REMEMBER)),
  );
  const setProject = (id: string) => {
    window.localStorage.setItem(REMEMBER, id);
    setProjectState(id);
  };
  const { data, loading } = usePoll<AnalysisResponse>(
    `/api/compute/analysis${project ? `?project=${project}` : ""}`,
    5 * 60_000,
  );
  if (!data) return <p className="text-sm text-text-secondary">{loading ? C.reading : C.failed}</p>;

  const r = data.report;
  const n = r?.numbers;
  const share =
    n && n.runSeconds > 0 ? Math.round((100 * n.thrownAwaySeconds) / n.runSeconds) : null;
  return (
    <div className="flex flex-col gap-5" data-speed>
      <p className="text-sm text-text-secondary">
        {C.intro}{" "}
        <a href="/docs/compute#shipping" className="underline underline-offset-2">
          {C.learn}
        </a>
      </p>
      {data.projects.length > 1 && (
        <ChoiceMenu
          label={C.project}
          align="start"
          value={data.selected ?? data.projects[0]!.id}
          onChange={setProject}
          options={data.projects.map((p) => ({ value: p.id, label: projectTitle(p) }))}
        />
      )}

      {!r || !n ? (
        <>
          <div
            className="ui-card-shell flex flex-col items-start gap-3 p-4 text-sm"
            data-speed-blocked
          >
            <p>{data.reason ?? C.failed}</p>
            {data.action === "connect-github" && <LinkGithubButton callbackUrl="/compute/speed" />}
          </div>
          <Findings of={data.waits ?? []} />
        </>
      ) : n.runs === 0 ? (
        <>
          <p className="text-sm text-text-secondary">{C.quiet(r.repo)}</p>
          <Findings of={r.findings} />
        </>
      ) : (
        <>
          <section aria-labelledby="speed-title" className="ui-card-shell p-5">
            <h2 id="speed-title" className="text-sm text-text-secondary">
              {C.window(r.repo)} <WhereFrom of="speed" />
            </h2>
            <p className="mt-2 text-3xl font-semibold tracking-tight" data-speed-share>
              {share === null ? C.noShare : C.share(share)}
            </p>
            <p className="mt-1 text-sm text-text-secondary">
              {C.totals(n.runs, span(n.runSeconds), span(n.thrownAwaySeconds))}
            </p>
            <p className="mt-3 text-sm">
              {C.changes(n.opened, n.merged)}
              {n.medianOpenToMergeSeconds !== null &&
                ` ${C.medianMerge(span(n.medianOpenToMergeSeconds))}`}
            </p>
            {r.isPrivate !== null && (
              <p className="mt-1 text-sm text-text-secondary">{r.isPrivate ? C.metered : C.free}</p>
            )}
          </section>

          <Findings of={r.findings} />

          <details className="text-sm text-text-secondary">
            <summary className="cursor-pointer">{C.notCovered}</summary>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
              {r.notMeasured.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
