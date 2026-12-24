"use client";

import Link from "next/link";
import type { AnalysisResponse } from "@/app/api/compute/analysis/route";
import { LinkGithubButton } from "@/components/onboarding/LinkGithubButton";
import { Findings } from "@/components/machines/SpeedFindings";
import { SectionHeading } from "@/components/ui/section-heading";
import { SPEED_COPY as C } from "@/config/speed";
import { useFetch } from "@/hooks/use-fetch";
import { useShown } from "@/hooks/use-shown";

/** The worst few: the whole list is on Compute. */
const SHOWN = 3;

/**
 * What slows this project down (R139): waiting for an answer, checks that ran
 * for nothing, changes that stood. The same reading as Compute's Speed, read
 * only when its tab is open.
 */
export function ProjectSlowdowns({ userProjectId }: { userProjectId: string }) {
  const [ref, open] = useShown<HTMLElement>();
  const { data, error } = useFetch<AnalysisResponse>(
    open ? `/api/compute/analysis?project=${encodeURIComponent(userProjectId)}` : null,
    { timeoutMs: 45_000 },
  );
  const found = data ? (data.report?.findings ?? data.waits) : [];
  return (
    <section ref={ref} className="ui-ptab-part" data-slowdowns>
      <SectionHeading title={C.slow} />
      {!data ? (
        <p className="text-sm text-text-secondary">{error ? C.slowFailed : C.reading}</p>
      ) : (
        <>
          {data.reason && <p className="text-sm text-text-secondary">{data.reason}</p>}
          {data.action === "connect-github" && (
            <div className="mt-2">
              <LinkGithubButton callbackUrl="/projects" />
            </div>
          )}
          {!data.reason && found.length === 0 && (
            <p className="text-sm text-text-secondary">{C.slowNothing}</p>
          )}
          <Findings of={found.slice(0, SHOWN)} heading={false} />
          <Link
            href={`/compute/speed?project=${encodeURIComponent(userProjectId)}`}
            className="ui-dpanel-more"
          >
            {found.length > SHOWN ? C.slowAll(found.length) : C.slowMore}
          </Link>
        </>
      )}
    </section>
  );
}
