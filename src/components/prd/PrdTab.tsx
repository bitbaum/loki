"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import { planLine, planName, type PrdPlanSummary } from "@/lib/prd/at-a-glance";
import type { PrdLoadResult } from "@/lib/prd/load";
import { PrdCompose } from "./PrdCompose";
import { PrdView } from "./PrdView";

type PrdResponse = { ok: true; prd: PrdLoadResult };

/** How often an open PRD is read again. */
const REFRESH_MS = 30_000;

type PrdTabProps = {
  projectId: string;
  /** The project's tab name, when the viewer may start work on it. */
  startIn?: string | null;
};

/** The PRD tab of a project: reads the page's data and shows one of its states. */
export function PrdTab(props: PrdTabProps) {
  return <ProjectPrdTab key={props.projectId} {...props} />;
}

/** Which plan this browser last read in a project; the address wins over it. */
const planKey = (projectId: string) => `loki:prd-plan:${projectId}`;

function ProjectPrdTab({ projectId, startIn = null }: PrdTabProps) {
  const inAddress = useSearchParams().get("prd") ?? "";
  // The plan chosen here: in the address so a link and a reload open the same
  // one, and remembered per project for the next visit (R48).
  const [slug, setSlug] = useState(inAddress);
  const { data: catalog } = useFetch<{ slugs: string[] }>(
    `/api/v1/projects/${projectId}/prd?catalog=1`,
    { timeoutMs: 35_000 },
  );
  const slugs = catalog?.slugs ?? [];
  const several = slugs.length > 1;
  const { data: progress } = useFetch<{ plans: PrdPlanSummary[] }>(
    several ? `/api/v1/projects/${projectId}/prd?catalog=progress` : null,
    { timeoutMs: 35_000 },
  );
  useEffect(() => {
    if (inAddress || !several) return;
    const last = localStorage.getItem(planKey(projectId));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (last && slugs.includes(last)) setSlug(last);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [several, inAddress, projectId]);
  const choose = (next: string) => {
    setSlug(next);
    localStorage.setItem(planKey(projectId), next);
    const url = new URL(window.location.href);
    url.searchParams.set("prd", next);
    // replaceState keeps the tab's own #prd and the reader's place.
    window.history.replaceState(null, "", url);
  };
  // With none chosen the page shows the first by name; the picker says so.
  const shown = slug && slugs.includes(slug) ? slug : (slugs[0] ?? "");
  return (
    <>
      {several && (
        <div className="mb-4">
          <ChoiceMenu
            label="Plan"
            align="start"
            value={shown}
            options={slugs.map((name) => {
              const plan = progress?.plans.find((p) => p.slug === name);
              return {
                value: name,
                label: planName(name, plan?.title),
                hint: plan ? planLine(plan) : undefined,
              };
            })}
            onChange={choose}
          />
        </div>
      )}
      {/* The plan the picker names is the plan that is read. With none chosen
          the server picked its own first, which was not the picker's: the menu
          ticked one plan over the other's page (seen 24 Dec 2026). */}
      <PrdPanel
        key={`${projectId}:${shown}`}
        projectId={projectId}
        startIn={startIn}
        slug={shown}
      />
    </>
  );
}

function PrdPanel({
  projectId,
  startIn,
  slug,
}: {
  projectId: string;
  startIn: string | null;
  slug: string;
}) {
  const { data, loading, error, refetch } = useFetch<PrdResponse>(
    `/api/v1/projects/${projectId}/prd${slug ? `?slug=${encodeURIComponent(slug)}` : ""}`,
    // Work moves while the page is open (R50): the sessions are read afresh,
    // the repository at most once a minute.
    { timeoutMs: 35_000, intervalMs: REFRESH_MS },
  );
  const copy = PRD_COPY.states;
  const [composing, setComposing] = useState(false);

  if (loading && !data) {
    return (
      <div className="ui-prd-loading" role="status">
        <span className="ui-prd-loading-ring" aria-hidden="true" />
        {copy.loading}
      </div>
    );
  }
  const prd = data?.prd;
  // A refresh that failed keeps what was read; only a first read says so.
  if ((error && !data) || !prd || prd.state === "unreadable") {
    return (
      <EmptyState
        icon={FileText}
        title={copy.unreadable.title}
        action={
          <button type="button" className="ui-btn-secondary" onClick={refetch}>
            {copy.unreadable.retry}
          </button>
        }
      >
        {copy.unreadable.body}
      </EmptyState>
    );
  }
  if (prd.state === "file-unreadable") {
    return (
      <EmptyState
        icon={FileText}
        title={copy.fileUnreadable.title}
        action={
          <button type="button" className="ui-btn-secondary" onClick={refetch}>
            {copy.fileUnreadable.retry}
          </button>
        }
      >
        {copy.fileUnreadable.body(prd.looked)}
      </EmptyState>
    );
  }
  if (prd.state === "no-repository") {
    return (
      <EmptyState
        icon={FileText}
        title={copy.noRepository.title}
        action={
          <Link href={`/projects/${projectId}/walkthrough`} className="ui-btn-primary">
            {copy.noRepository.draw}
          </Link>
        }
      >
        {copy.noRepository.body}
      </EmptyState>
    );
  }
  if (prd.state === "no-prd") {
    return (
      <>
        <EmptyState
          icon={FileText}
          title={copy.noPrd.title}
          // Only for someone who may start work on the project.
          action={
            startIn ? (
              <button
                type="button"
                className="ui-btn-primary min-h-11"
                onClick={() => setComposing(true)}
              >
                {PRD_COPY.compose.createButton}
              </button>
            ) : undefined
          }
        >
          {copy.noPrd.body(prd.batchBranch)}
        </EmptyState>
        {composing && startIn && (
          <PrdCompose
            mode={{ kind: "create", project: startIn }}
            tab={startIn}
            batchBranch={prd.batchBranch}
            onClose={() => setComposing(false)}
          />
        )}
      </>
    );
  }
  return <PrdView data={prd.data} projectId={projectId} startIn={startIn} onChanged={refetch} />;
}
