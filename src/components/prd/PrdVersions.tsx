"use client";

import { PRD_COPY } from "@/config/prd-copy";
import { versionOfFile, type PrdChange } from "@/lib/prd/changes";
import type { PrdPageData } from "@/lib/prd/page-data";
import { cn } from "@/lib/utils";
import { PrdOwnChanges } from "./PrdOwnChanges";

function VersionLine({ change }: { change: PrdChange }) {
  return (
    <p className="ui-prd-sheet-text">
      <strong className="font-medium text-text-primary">
        {change.version} · {change.when}
      </strong>{" "}
      {change.text}
    </p>
  );
}

/**
 * The PRD's versions (R5.8): whether the build has caught up, this account's
 * own changes, what each version changed, and the earlier files to read.
 */
export function PrdVersions({
  data,
  projectId,
  canWrite,
  onChanged,
  onWrite,
  onRead,
}: {
  data: PrdPageData;
  projectId?: string;
  /** May start a session that writes the changes into the file. */
  canWrite: boolean;
  onChanged?: () => void;
  onWrite: () => void;
  /** Open an earlier version, by its file name. */
  onRead: (version: string) => void;
}) {
  const copy = PRD_COPY.versions;
  const kept = projectId ? (data.versions ?? []) : [];
  const behind =
    data.changes[0] && data.version && data.changes[0].version !== data.version
      ? copy.listBehind(data.changes[0].version, data.version)
      : null;
  if (!data.changes.length && !data.buildVersion && !data.own?.length && !kept.length) return null;
  return (
    <section className="ui-prd-card ui-prd-reports" aria-label={copy.title}>
      <h3 className="ui-prd-kicker">{copy.title}</h3>
      {/* A PRD may change while a build runs; a build that has not caught up
          is building from an older text. */}
      {data.buildVersion && (
        <p
          className={cn("ui-prd-sheet-text", !data.buildVersion.caughtUp && "text-status-warning")}
          role="status"
        >
          {data.buildVersion.text}
        </p>
      )}
      {data.own?.length && projectId && onChanged ? (
        <PrdOwnChanges
          projectId={projectId}
          slug={data.slug}
          changes={data.own}
          forFile={canWrite ? (data.ownForFile ?? null) : null}
          onChanged={onChanged}
          onWrite={onWrite}
        />
      ) : null}
      {behind && <p className="ui-prd-note">{behind}</p>}
      {data.changes[0] && <VersionLine change={data.changes[0]} />}
      {data.changes.length > 1 && (
        <details className="ui-prd-report-more">
          <summary>{copy.all(data.changes.length)}</summary>
          {data.changes.slice(1).map((change) => (
            <VersionLine key={change.version} change={change} />
          ))}
        </details>
      )}
      {kept.length > 0 && (
        <details className="ui-prd-report-more">
          <summary>{copy.kept(kept.length)}</summary>
          <ul>
            {kept.map((file) => (
              <li key={file}>
                <button
                  type="button"
                  className="ui-btn-ghost min-h-11"
                  onClick={() => onRead(file)}
                >
                  {copy.read(versionOfFile(file))}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
