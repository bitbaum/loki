"use client";

import Link from "next/link";
import { useState } from "react";
import { FileText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import type { PrdLoadResult } from "@/lib/prd/load";
import { PrdCompose } from "./PrdCompose";
import { PrdView } from "./PrdView";

type PrdResponse = { ok: true; prd: PrdLoadResult };

type PrdTabProps = {
  projectId: string;
  /** The project's tab name, when the viewer may start work on it. */
  startIn?: string | null;
};

/** The PRD tab of a project: reads the page's data and shows one of its states. */
export function PrdTab(props: PrdTabProps) {
  return <ProjectPrdTab key={props.projectId} {...props} />;
}

function ProjectPrdTab({ projectId, startIn = null }: PrdTabProps) {
  const [slug, setSlug] = useState("");
  const { data: catalog } = useFetch<{ slugs: string[] }>(
    `/api/v1/projects/${projectId}/prd?catalog=1`,
    { timeoutMs: 35_000 },
  );
  return (
    <>
      {(catalog?.slugs?.length ?? 0) > 1 && (
        <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          Project plan
          <select
            className="ui-input min-h-11"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          >
            <option value="">Default plan</option>
            {catalog?.slugs.map((name) => (
              <option key={name} value={name}>
                {name.replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase())}
              </option>
            ))}
          </select>
        </label>
      )}
      <PrdPanel key={`${projectId}:${slug}`} projectId={projectId} startIn={startIn} slug={slug} />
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
    { timeoutMs: 35_000 },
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
  if (error || !prd || prd.state === "unreadable") {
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
