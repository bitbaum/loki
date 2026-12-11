"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { BookOpen, Download, MessageSquare, Network, Search, ShieldCheck } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { DOCS_GUIDES, matchGuides, type DocsGuide } from "@/config/docs-guides";

const ICON: Record<DocsGuide["id"], typeof BookOpen> = {
  quickstart: BookOpen,
  desktop: Download,
  widget: MessageSquare,
  how: Network,
  "runs-without-you": ShieldCheck,
};

/**
 * Help and report a problem (redesign PRD 6.2, sheets `u-help-*`): the guides
 * with a search over them, and the way to report a problem.
 *
 * A report is written in the feedback sheet, the one place a report is
 * written anywhere in Loki; it attaches the page and the time by itself. The
 * sheet draws a field of its own here; a second place to write a report
 * would be a second thing to keep right, so the button opens the first.
 */
export function HelpPanel({ onClose, onReport }: { onClose: () => void; onReport: () => void }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const guides = matchGuides(query);
  return (
    <DetailSheet title="Help" subtitle="Help and report a problem" onClose={onClose}>
      <div className="ui-help">
        <label htmlFor={searchId} className="ui-help-search">
          <Search className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
          <span className="sr-only">Search the docs</span>
          <input
            id={searchId}
            type="search"
            className="ui-help-search-input"
            placeholder="Search the docs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <section aria-label="Guides" className="ui-help-group">
          <h3 className="ui-help-kicker">Guides</h3>
          {guides.length === 0 ? (
            <p className="ui-help-none">
              No guide says that. All {DOCS_GUIDES.length} are on the{" "}
              <Link href="/docs" className="underline underline-offset-2" onClick={onClose}>
                Documentation page
              </Link>
              .
            </p>
          ) : (
            <ul>
              {guides.map((guide) => {
                const Icon = ICON[guide.id];
                return (
                  <li key={guide.id}>
                    <Link href={guide.href} className="ui-help-guide" onClick={onClose}>
                      <span className="ui-help-guide-icon">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="ui-help-guide-title">{guide.title}</span>
                        <span className="ui-help-guide-short">{guide.short}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-label="Report a problem" className="ui-help-group ui-help-report">
          <h3 className="ui-help-kicker">Report a problem</h3>
          <p className="ui-help-none">Say what went wrong. Loki attaches this page and the time.</p>
          <div className="px-4">
            <button type="button" className="ui-btn-primary min-h-11 w-full" onClick={onReport}>
              Report a problem
            </button>
          </div>
        </section>
      </div>
    </DetailSheet>
  );
}
