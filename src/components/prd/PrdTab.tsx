"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { PRD_CHANGE_COPY, PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import { useShown } from "@/hooks/use-shown";
import { planLine, planName, type PrdPlanSummary } from "@/lib/prd/at-a-glance";
import type { PrdLoadResult } from "@/lib/prd/load";
import { OWN_PLAN_PHASES, OWN_PLAN_SLUG } from "@/lib/prd/own-plan";
import { PrdCompose } from "./PrdCompose";
import { AddItem } from "./PrdOwnChanges";
import { PrdProposals } from "./PrdProposals";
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

/** Keeps the plan that is shown in the address, so a link and a reload open the same one. */
function putInAddress(slug: string) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("prd") === slug) return;
  url.searchParams.set("prd", slug);
  // replaceState keeps the tab's own #prd and the reader's place.
  window.history.replaceState(null, "", url);
}

function ProjectPrdTab({ projectId, startIn = null }: PrdTabProps) {
  const inAddress = useSearchParams().get("prd") ?? "";
  // A closed tab stays mounted: it reads nothing until it is opened, and
  // stops asking when it is left.
  const [ref, open] = useShown<HTMLDivElement>();
  // The plan asked for: the address, else the one last read here, else none,
  // and the server shows the project's main plan (R48). Null: not looked up yet.
  const [slug, setSlug] = useState<string | null>(inAddress || null);
  // The plan the page really shows.
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (slug === null) setSlug(localStorage.getItem(planKey(projectId)) ?? "");
  }, [slug, projectId]);
  const [opened, setOpened] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void (open && setOpened(true)), [open]);

  const { data: catalog } = useFetch<{ slugs: string[] }>(
    opened ? `/api/v1/projects/${projectId}/prd?catalog=1` : null,
    { timeoutMs: 35_000 },
  );
  const slugs = catalog?.slugs ?? [];
  const several = slugs.length > 1;
  const { data: progress } = useFetch<{ plans: PrdPlanSummary[] }>(
    opened && several ? `/api/v1/projects/${projectId}/prd?catalog=progress` : null,
    { timeoutMs: 35_000 },
  );
  useEffect(() => {
    if (several && shown && open) putInAddress(shown);
  }, [several, shown, open]);
  const choose = (next: string) => {
    setSlug(next);
    setShown(next);
    localStorage.setItem(planKey(projectId), next);
    putInAddress(next);
  };
  return (
    <div ref={ref}>
      {several && (
        <div className="mb-4">
          <ChoiceMenu
            label="Plan"
            align="start"
            value={shown ?? slug ?? ""}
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
      {!opened || slug === null ? (
        <PrdLoading />
      ) : (
        <PrdPanel
          key={`${projectId}:${slug}`}
          projectId={projectId}
          startIn={startIn}
          slug={slug}
          open={open}
          onShown={setShown}
          onChoose={choose}
        />
      )}
    </div>
  );
}

function PrdLoading() {
  return (
    <div className="ui-prd-loading" role="status">
      <span className="ui-prd-loading-ring" aria-hidden="true" />
      {PRD_COPY.states.loading}
    </div>
  );
}

function PrdPanel({
  projectId,
  startIn,
  slug,
  open,
  onShown,
  onChoose,
}: {
  projectId: string;
  startIn: string | null;
  slug: string;
  /** The tab is the one being looked at. */
  open: boolean;
  /** The plan that was read, which is not always the one asked for. */
  onShown: (slug: string) => void;
  onChoose: (slug: string) => void;
}) {
  const { data, loading, error, refetch } = useFetch<PrdResponse>(
    `/api/v1/projects/${projectId}/prd${slug ? `?slug=${encodeURIComponent(slug)}` : ""}`,
    // Work moves while the page is open (R50): the sessions are read afresh,
    // the repository at most once a minute.
    { timeoutMs: 35_000, intervalMs: open ? REFRESH_MS : undefined },
  );
  const read = data?.prd.state === "ready" ? data.prd.data.slug : null;
  useEffect(() => {
    if (read) onShown(read);
  }, [read, onShown]);
  const copy = PRD_COPY.states;
  const [composing, setComposing] = useState<"new" | "review" | null>(null);
  const [adding, setAdding] = useState(false);

  if (loading && !data) return <PrdLoading />;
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
  if (prd.state === "plan-missing") {
    return (
      <EmptyState
        icon={FileText}
        title={copy.planMissing.title}
        action={
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            onClick={() => onChoose(prd.plans[0]!)}
          >
            {copy.planMissing.open(planName(prd.plans[0]!))}
          </button>
        }
      >
        {copy.planMissing.body(planName(prd.slug))}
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
  // The first thing on the list makes the plan: it is kept in Loki (own-plan.ts).
  const firstItem = startIn && (
    <button type="button" className="ui-btn-primary min-h-11" onClick={() => setAdding(true)}>
      {PRD_CHANGE_COPY.first}
    </button>
  );
  const addSheet = adding && startIn && (
    <AddItem
      projectId={projectId}
      slug={OWN_PLAN_SLUG}
      phases={OWN_PLAN_PHASES}
      onClose={() => setAdding(false)}
      onChanged={refetch}
    />
  );
  if (prd.state === "no-repository") {
    return (
      <>
        <EmptyState
          icon={FileText}
          title={copy.noRepository.title}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {firstItem}
              <Link
                href={`/projects/${projectId}/walkthrough`}
                className="ui-btn-secondary min-h-11"
              >
                {copy.noRepository.draw}
              </Link>
            </div>
          }
        >
          {copy.noRepository.body}
        </EmptyState>
        {addSheet}
      </>
    );
  }
  if (prd.state === "no-prd") {
    return (
      <>
        {/* A plan that was written and waits for its yes comes before "write one". */}
        {startIn && <PrdProposals projectId={projectId} slug={null} onChanged={refetch} />}
        <EmptyState
          icon={FileText}
          title={copy.noPrd.title}
          // Only for someone who may start work on the project.
          action={
            startIn ? (
              <div className="flex flex-wrap justify-center gap-2">
                {firstItem}
                <button
                  type="button"
                  className="ui-btn-secondary min-h-11"
                  onClick={() => setComposing("new")}
                >
                  {PRD_COPY.compose.createButton}
                </button>
              </div>
            ) : undefined
          }
        >
          {copy.noPrd.body(prd.batchBranch)}
        </EmptyState>
        {addSheet}
        {composing && startIn && (
          <PrdCompose
            mode={{ kind: "create", project: startIn }}
            tab={startIn}
            batchBranch={prd.batchBranch}
            onClose={() => setComposing(null)}
          />
        )}
      </>
    );
  }
  return (
    <>
      <PrdView data={prd.data} projectId={projectId} startIn={startIn} onChanged={refetch} />
      {/* A project can have another plan beside this one (R47). */}
      {startIn && prd.data.slug !== OWN_PLAN_SLUG && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => setComposing("review")}
          >
            {PRD_COPY.compose.reviewButton}
          </button>
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => setComposing("new")}
          >
            {PRD_COPY.compose.another}
          </button>
        </div>
      )}
      {composing && startIn && (
        <PrdCompose
          mode={
            composing === "review"
              ? { kind: "review", slug: prd.data.slug, version: prd.data.version }
              : { kind: "create", project: startIn, freeFrom: prd.data.freeFrom }
          }
          tab={startIn}
          batchBranch={prd.data.batchBranch}
          keptPrivate={composing === "review" && Boolean(prd.data.private)}
          onClose={() => setComposing(null)}
        />
      )}
    </>
  );
}
