"use client";

/**
 * Publish and Undo for a site that is a row (ADR-0001 D5).
 *
 * What the public sees is one pointer: the published version. The preview is
 * the version being worked on. So the panel answers three questions and gives
 * one button for each:
 *   - is what I am looking at in the preview what the public sees?  → Publish
 *   - the last publish was a mistake                                → Undo
 *   - I want an earlier one back                                     → Publish this one
 * Nothing is rebuilt; the address shows the change on the next request.
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Eye, History, Loader2, RotateCcw, Upload } from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { compactRelativeDate } from "@/lib/dates";
import { siteStatusLine, undoTarget, type DataSiteSummary } from "@/lib/sites/summary";

type Props = {
  site: DataSiteSummary;
  previewUrl: string;
  publicUrl: string;
};

export function SitePublishPanel({ site, previewUrl, publicUrl }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const live = site.state === "published";
  const unpublished = site.previewN !== null && site.previewN !== site.publishedN;
  const undo = undoTarget(site);
  const versions = showAll ? site.versions : site.versions.slice(0, 5);

  async function call(key: string, url: string, body: unknown, success: string) {
    setBusy(key);
    setError(null);
    setDone(null);
    try {
      const res = await postJson(url, body);
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "That did not work. Try again.");
      setDone(success);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach Loki — try again.");
    } finally {
      setBusy(null);
    }
  }

  const publish = (n?: number) =>
    call(
      n === undefined ? "publish" : `publish-${n}`,
      `/api/sites/${site.id}/publish`,
      n === undefined ? {} : { n },
      `Version ${n ?? site.previewN} is public now.`,
    );
  const setState = (state: "published" | "offline") =>
    call(
      state,
      `/api/sites/${site.id}/state`,
      { state },
      state === "offline" ? "The site is offline." : "The site is back online.",
    );

  if (site.state === "deleted") {
    return (
      <section className="ui-project-detail-block" aria-labelledby="site-publish-title">
        <h2 id="site-publish-title" className="ui-project-section-title">
          Website
        </h2>
        <p className="text-sm text-text-secondary">{siteStatusLine(site)}</p>
      </section>
    );
  }

  return (
    <section className="ui-project-detail-block space-y-4" aria-labelledby="site-publish-title">
      <div>
        <h2 id="site-publish-title" className="ui-project-section-title">
          Website
        </h2>
        <p className="mt-1 text-sm text-text-secondary" role="status">
          {siteStatusLine(site)}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {site.unwritten && (
          <Link href={`/sites/${site.id}`} className="ui-btn-primary min-h-11">
            Open it to write it
          </Link>
        )}
        {!site.unwritten && (unpublished || site.publishedN === null) && site.previewN !== null && (
          <button
            type="button"
            className="ui-btn-primary min-h-11 gap-1.5"
            disabled={busy !== null}
            onClick={() => void publish()}
          >
            {busy === "publish" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            Publish version {site.previewN}
          </button>
        )}
        {live && undo !== null && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11 gap-1.5"
            disabled={busy !== null}
            onClick={() => void publish(undo)}
            title={`Make version ${undo} public again`}
          >
            {busy === `publish-${undo}` ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            )}
            Undo — back to version {undo}
          </button>
        )}
        <a
          href={previewUrl}
          target="_blank"
          rel="noreferrer"
          className="ui-btn-ghost min-h-11 gap-1.5"
        >
          <Eye className="h-4 w-4" aria-hidden="true" /> Preview
        </a>
        {live && (
          <a
            href={publicUrl}
            target="_blank"
            rel="noreferrer"
            className="ui-btn-ghost min-h-11 gap-1.5"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open the site
          </a>
        )}
      </div>

      {(done || error) && (
        <p
          className={`text-sm ${error ? "text-status-negative" : "text-text-secondary"}`}
          role="alert"
        >
          {error ?? done}
        </p>
      )}

      <div>
        <h3 className="flex items-center gap-2 text-sm font-medium text-text-primary">
          <History className="h-3.5 w-3.5" aria-hidden="true" /> Versions
        </h3>
        <ol className="mt-2 divide-y divide-border-subtle rounded-lg border border-border-subtle">
          {versions.map((v) => {
            const isPublic = live && v.n === site.publishedN;
            const isPreview = v.n === site.previewN;
            return (
              <li
                key={v.n}
                className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
              >
                <span className="font-mono text-xs text-text-tertiary">v{v.n}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-primary">{v.note ?? "No note"}</span>
                  <span className="block text-xs text-text-tertiary">
                    {compactRelativeDate(v.createdAt)}
                  </span>
                </span>
                {isPublic && <span className="ui-tag ui-tag-positive">Public</span>}
                {isPreview && !isPublic && <span className="ui-tag ui-tag-neutral">Preview</span>}
                {!isPublic && !(site.unwritten && isPreview) && (
                  <button
                    type="button"
                    className="ui-btn-ghost min-h-11 text-sm"
                    disabled={busy !== null}
                    onClick={() => void publish(v.n)}
                  >
                    {busy === `publish-${v.n}` ? "Publishing…" : "Publish this one"}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        {site.versions.length > 5 && (
          <button
            type="button"
            className="ui-btn-text-cancel mt-2 min-h-11"
            onClick={() => setShowAll((s) => !s)}
          >
            {showAll ? "Show fewer" : `Show all ${site.versions.length} versions`}
          </button>
        )}
      </div>

      {site.publishedN !== null && (
        <div className="border-t border-border-subtle pt-3">
          {live ? (
            <button
              type="button"
              className="ui-btn-ghost min-h-11"
              disabled={busy !== null}
              onClick={() => void setState("offline")}
            >
              {busy === "offline" ? "Taking it offline…" : "Take the site offline"}
            </button>
          ) : (
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              disabled={busy !== null}
              onClick={() => void setState("published")}
            >
              {busy === "published"
                ? "Putting it back…"
                : `Put version ${site.publishedN} back online`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
