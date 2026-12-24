"use client";

import { useState } from "react";
import Link from "next/link";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { projectTitle } from "@/lib/project-display";
import { usePoll } from "@/hooks/use-poll";
import { span } from "@/lib/analyzer/findings";
import type { AnalysisResponse } from "@/app/api/compute/analysis/route";
import { SectionHeading } from "@/components/ui/section-heading";
import { Segmented } from "@/components/ui/segmented";
import type { PlaceFilter, ProjectAdvice, RunPlace } from "@/lib/compute/adviser";
import { WhereFrom } from "@/components/ui/where-from";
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
    typeof window === "undefined" ? null : window.localStorage.getItem(REMEMBER),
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

          {data.advice && <WhereToRun advice={data.advice} />}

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

const FILTERS: Array<{ id: PlaceFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "free", label: "Free" },
  { id: "placeChosen", label: "I pick the country" },
  { id: "independent", label: "Independent" },
];

/** What holds the project back, the best place for its checks, and the rest. */
function WhereToRun({ advice }: { advice: ProjectAdvice }) {
  const [filter, setFilter] = useState<PlaceFilter>("all");
  const others = advice.others.filter((p) => filter === "all" || p[filter]);
  return (
    <section aria-labelledby="speed-place" className="flex flex-col gap-3" data-advice>
      <SectionHeading id="speed-place" title={C.place} />
      <p className="text-sm">
        {advice.bottleneck} <span className="text-text-secondary">{C.fix}</span> {advice.fix}
      </p>
      <p className="text-sm text-text-secondary">{C.best}</p>
      <Place place={advice.best} main />
      <p className="text-sm text-text-secondary">{C.other}</p>
      <Segmented
        label={C.other}
        options={FILTERS}
        value={filter}
        onChange={(id) => setFilter(id as PlaceFilter)}
      />
      {others.length === 0 && <p className="text-sm text-text-secondary">{C.noOther}</p>}
      {others.map((p) => (
        <Place key={p.id} place={p} />
      ))}
    </section>
  );
}

function Place({ place, main = false }: { place: RunPlace; main?: boolean }) {
  const look = `${main ? "ui-btn-primary" : "ui-btn-secondary"} mt-3 min-h-11 self-start`;
  return (
    <div className="ui-card-shell flex flex-col p-4 text-sm" data-place={place.id}>
      <p className="font-medium">{place.title}</p>
      <p className="mt-1">{place.price}</p>
      <p className="mt-2 text-text-secondary">Where: {place.where}</p>
      <p className="text-text-secondary">Who can see the work: {place.whoSees}</p>
      <p className="text-text-secondary">What is worse: {place.downside}</p>
      {place.action &&
        (place.action.external ? (
          <a className={look} href={place.action.href} target="_blank" rel="noreferrer">
            {place.action.label}
          </a>
        ) : (
          <Link className={look} href={place.action.href}>
            {place.action.label}
          </Link>
        ))}
    </div>
  );
}

/** What it cost, worst first, each with its fix; nothing while there is none. */
function Findings({ of: findings }: { of: AnalysisResponse["waits"] }) {
  if (findings.length === 0) return null;
  return (
    <section aria-labelledby="speed-findings">
      <h2 id="speed-findings" className="ui-mgroup-title">
        {C.findings} <WhereFrom of="speed-finding" />
      </h2>
      <ol className="mt-3 flex flex-col gap-2">
        {findings.map((f) => (
          <li key={f.id + f.headline} className="ui-card-shell p-4 text-sm" data-finding={f.id}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium">{f.headline}</p>
              {f.lostSeconds !== null && (
                <p className="shrink-0 tabular-nums text-text-secondary">{span(f.lostSeconds)}</p>
              )}
            </div>
            <p className="mt-2">
              <span className="text-text-secondary">{C.fix} </span>
              {f.fix}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer text-text-secondary">{C.why}</summary>
              <p className="mt-2 text-text-secondary">{f.detail}</p>
              {f.changes.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1">
                  {f.changes.map((c) => (
                    <li key={c.number}>
                      <a
                        className="underline underline-offset-2"
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        #{c.number}
                      </a>{" "}
                      <span className="text-text-secondary">{c.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
