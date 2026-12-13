import { ExternalLink } from "lucide-react";
import type { ProjectDossier } from "@/db/queries/project-dossier";
import { formatBtc } from "@/lib/format";
import { DoneSection, NowSection } from "./ProjectDossierSections";

/**
 * What happened on a project, under its sessions (it was the "Activity"
 * tab): what runs now, the recent work, and what OrangeCat has confirmed as
 * funding when the project is linked there.
 */
export function ProjectWhatHappened({
  dossier,
  projectId,
  fundingUrl,
}: {
  dossier: ProjectDossier;
  projectId: string;
  /** The project's public page on OrangeCat, when it is linked. */
  fundingUrl: string | null;
}) {
  const funding = dossier.orangecatFunding;
  return (
    <section className="space-y-6" aria-label="Activity">
      <NowSection dossier={dossier} interactive={false} showBrief={false} />
      <DoneSection
        dossier={dossier}
        runHref={
          dossier.readonly ? undefined : (runId) => `/projects/${projectId}/watch?run=${runId}`
        }
      />
      {fundingUrl && funding && funding.totalBtc > 0 && (
        <div className="mt-5 flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface-base p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="ui-micro-label">Confirmed on OrangeCat</div>
            <div className="mt-1 text-xl font-semibold text-text-primary">
              {formatBtc(funding.totalBtc)} BTC
            </div>
            <div className="mt-1 text-sm text-text-secondary">
              {funding.contributorCount} confirmed{" "}
              {funding.contributorCount === 1 ? "contribution" : "contributions"}
            </div>
          </div>
          <a
            href={fundingUrl}
            target="_blank"
            rel="noreferrer"
            className="ui-btn-secondary min-h-11 gap-1.5"
          >
            Share and fund <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>
      )}
    </section>
  );
}
