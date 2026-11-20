/**
 * PR / diff / CI / deploy / live preview links for a finished run.
 * Shared by Terminal's Loki rail and the project Done run history so both
 * surfaces say the same thing about the same ledger.
 */
import type { RunOutcomeArtifacts as Artifacts } from "@/lib/run-outcome-artifacts";
import { shippingLanded } from "@/lib/control-run-shipping";
import { FIX_SHIP_STATE } from "@/lib/feedback/fix-shipping";

export function RunOutcomeArtifactsBlock({
  artifacts,
  compact = false,
}: {
  artifacts: Artifacts;
  /** Terminal rail: tighter stack. Project Done: inline chips. */
  compact?: boolean;
}) {
  const landed = shippingLanded(artifacts.shipping);
  const tag = landed ? "ui-tag-positive" : "ui-tag-neutral";

  if (compact) {
    return (
      <div className="flex flex-col gap-1.5" data-testid="run-outcome-artifacts">
        {artifacts.line && (
          <p className="text-xs font-medium text-text-primary">{artifacts.line}</p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {artifacts.prUrl && (
            <a
              href={artifacts.prUrl}
              target="_blank"
              rel="noreferrer"
              className={`ui-tag ${tag}`}
              title="Pull request for this run"
            >
              {artifacts.prNumber ? `PR #${artifacts.prNumber}` : "Pull request"}
            </a>
          )}
          {artifacts.diffUrl && (
            <a
              href={artifacts.diffUrl}
              target="_blank"
              rel="noreferrer"
              className="ui-tag ui-tag-neutral"
              title="Files changed on GitHub"
            >
              Diff
            </a>
          )}
          {artifacts.checksUrl && artifacts.ciLabel && (
            <a
              href={artifacts.checksUrl}
              target="_blank"
              rel="noreferrer"
              className="ui-tag ui-tag-neutral"
              title={artifacts.ciLabel}
            >
              CI
            </a>
          )}
          {artifacts.deployUrl && (
            <a
              href={artifacts.deployUrl}
              target="_blank"
              rel="noreferrer"
              className={`ui-tag ${
                artifacts.shipping.state === FIX_SHIP_STATE.DEPLOY_FAILED
                  ? "ui-tag-negative"
                  : tag
              }`}
              title={artifacts.deployLabel ?? "Deploy workflow"}
            >
              Deploy
            </a>
          )}
          {artifacts.previewUrl && (
            <a
              href={artifacts.previewUrl}
              target="_blank"
              rel="noreferrer"
              className={`ui-tag ${landed ? "ui-tag-positive" : "ui-tag-neutral"}`}
              title={artifacts.previewLabel ?? "Live page"}
            >
              Preview
            </a>
          )}
        </div>
        {artifacts.ciLabel && (
          <p className="text-micro text-text-tertiary">{artifacts.ciLabel}</p>
        )}
        {artifacts.deployLabel && !artifacts.deployUrl && (
          <p className="text-micro text-text-tertiary">{artifacts.deployLabel}</p>
        )}
        {artifacts.previewLabel && artifacts.previewUrl && (
          <p className="text-micro text-text-tertiary">{artifacts.previewLabel}</p>
        )}
      </div>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid="run-outcome-artifacts">
      {artifacts.line && artifacts.prUrl ? (
        <a
          href={artifacts.prUrl}
          target="_blank"
          rel="noreferrer"
          className={`ui-tag ${tag}`}
          title="Where this run's change got to after the run closed"
        >
          {artifacts.line}
        </a>
      ) : artifacts.line ? (
        <span className={`ui-tag ${tag}`}>{artifacts.line}</span>
      ) : null}
      {artifacts.diffUrl && (
        <a
          href={artifacts.diffUrl}
          target="_blank"
          rel="noreferrer"
          className="ui-tag ui-tag-neutral"
          title="Files changed on GitHub"
        >
          Diff
        </a>
      )}
      {artifacts.checksUrl && (
        <a
          href={artifacts.checksUrl}
          target="_blank"
          rel="noreferrer"
          className="ui-tag ui-tag-neutral"
          title={artifacts.ciLabel ?? "CI checks on the pull request"}
        >
          CI
        </a>
      )}
      {artifacts.deployUrl && (
        <a
          href={artifacts.deployUrl}
          target="_blank"
          rel="noreferrer"
          className={`ui-tag ${
            artifacts.shipping.state === FIX_SHIP_STATE.DEPLOY_FAILED
              ? "ui-tag-negative"
              : tag
          }`}
          title={artifacts.deployLabel ?? "Deploy workflow"}
        >
          Deploy
        </a>
      )}
      {artifacts.previewUrl && (
        <a
          href={artifacts.previewUrl}
          target="_blank"
          rel="noreferrer"
          className={`ui-tag ${landed ? "ui-tag-positive" : "ui-tag-neutral"}`}
          title={artifacts.previewLabel ?? "Live page"}
        >
          Preview
        </a>
      )}
    </span>
  );
}
