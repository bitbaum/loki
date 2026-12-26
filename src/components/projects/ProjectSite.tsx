"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, Loader2 } from "lucide-react";
import { useFetch } from "@/hooks/use-fetch";
import type { ProjectSiteView } from "@/lib/project-site";
import { deviceTimeZone } from "@/lib/device-time-zone";
import { cn } from "@/lib/utils";

const PAGE_DOT = {
  checked: "ui-dot-positive",
  blocked: "ui-dot-neutral",
  failed: "ui-dot-negative",
} as const;

/**
 * A project's Site tab (redesign PRD 6.4): the live address, the pages Loki
 * opened on its last walk through the site and what it found. The walk itself
 * opens on its own screen, where the person watches, takes over and decides
 * what gets fixed.
 */
export function ProjectSite({ projectId }: { projectId: string }) {
  const [timeZone] = useState(deviceTimeZone);
  const { data, error, loading, refetch } = useFetch<{ site: ProjectSiteView }>(
    `/api/v1/projects/${projectId}/site${timeZone ? `?tz=${encodeURIComponent(timeZone)}` : ""}`,
  );
  const site = data?.site;

  if (!site) {
    if (loading) {
      return (
        <p className="flex items-center gap-2 text-sm text-text-secondary" role="status">
          <Loader2 className="ui-spinner" aria-hidden="true" /> Reading the last walk through the
          site…
        </p>
      );
    }
    return (
      <div className="ui-psite-card" role="alert">
        <p className="text-base text-text-primary">The site&apos;s last walk could not be read.</p>
        {error && <p className="text-sm text-text-secondary">{error}</p>}
        <button type="button" className="ui-btn-secondary min-h-11 self-start" onClick={refetch}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="ui-psite">
      <section className="ui-psite-card" aria-label="Live site">
        <h3 className="ui-prd-kicker">Live site</h3>
        {site.address && site.url ? (
          <a href={site.url} target="_blank" rel="noreferrer" className="ui-psite-address">
            {site.address}
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : (
          <p className="text-sm text-text-secondary">No live address.</p>
        )}
        <p className="text-sm text-text-secondary" role="status">
          {site.headline}
        </p>
        <Link href={`/projects/${projectId}/review`} className="ui-btn-primary min-h-11 self-start">
          {site.action}
        </Link>
        <p className="text-xs text-text-tertiary">
          Loki clicks through the site as a visitor would and lists what looks wrong. You decide
          what gets fixed.
        </p>
      </section>

      {site.pages.length > 0 && (
        <section className="ui-psite-card" aria-label="Pages">
          <h3 className="ui-prd-kicker">Pages · {site.pages.length}</h3>
          <ul className="ui-psite-list">
            {site.pages.map((page) => (
              <li key={page.path} className="ui-psite-row">
                <span className={cn("ui-dot", PAGE_DOT[page.state])} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-text-primary">{page.path}</span>
                  {page.state !== "checked" && (
                    <span className="block text-xs text-text-tertiary">{page.note}</span>
                  )}
                </span>
                {page.state === "checked" && (
                  <span className="shrink-0 text-xs text-text-tertiary">{page.note}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {site.findings.length > 0 && (
        <section className="ui-psite-card" aria-label="Findings from the last walk">
          <h3 className="ui-prd-kicker">Findings from the last walk · {site.findings.length}</h3>
          <ul className="ui-psite-list">
            {site.findings.map((finding) => (
              <li key={finding.id} className="ui-psite-row">
                <span
                  className={cn("ui-dot", finding.waits ? "ui-dot-warning" : "ui-dot-neutral")}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-primary">{finding.title}</span>
                  <span className="block text-xs text-text-tertiary">
                    {finding.kind} · {finding.state}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
