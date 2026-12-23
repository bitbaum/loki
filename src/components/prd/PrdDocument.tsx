"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { MarkdownText } from "@/components/ui/markdown-text";
import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import type { PrdPageData } from "@/lib/prd/page-data";

/**
 * The PRD itself, to read (redesign PRD R5.6): its sections in a list, one
 * section on screen at a time, as written. A long PRD in one piece is not
 * something a phone shows; a section is.
 */
export function PrdDocument({
  projectId,
  slug,
  sections,
  startAt,
  onClose,
  onChange,
}: {
  projectId: string;
  slug: string;
  sections: PrdPageData["sections"];
  /** The section to open on: where an item is written. */
  startAt?: number;
  onClose: () => void;
  /** Offered to someone who may start work: change the section being read. */
  onChange?: (sectionTitle: string) => void;
}) {
  const copy = PRD_COPY.document;
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      sections.findIndex((s) => s.index === startAt),
    ),
  );
  const current = sections[at] ?? sections[0];
  const { data, loading, error } = useFetch<{ section: { title: string; text: string } }>(
    current
      ? `/api/v1/projects/${projectId}/prd?section=${current.index}&slug=${encodeURIComponent(slug)}`
      : null,
  );
  return (
    <DetailSheet
      title={copy.title}
      subtitle={copy.sections(sections.length)}
      onClose={onClose}
      size="lg"
    >
      <label className="ui-prd-doc-pick">
        <span className="sr-only">{copy.pick}</span>
        <select
          className="ui-input min-h-11 w-full"
          value={at}
          onChange={(event) => setAt(Number(event.target.value))}
        >
          {sections.map((section, i) => (
            <option key={section.index} value={i}>
              {section.title}
            </option>
          ))}
        </select>
      </label>
      {loading && !data ? (
        <p className="ui-prd-note" role="status">
          {copy.loading}
        </p>
      ) : error || !data ? (
        <p className="ui-prd-note" role="alert">
          {copy.failed}
        </p>
      ) : (
        <MarkdownText text={data.section.text} className="ui-prd-doc" />
      )}
      {onChange && current && (
        <button
          type="button"
          className="ui-btn-secondary min-h-11 self-start"
          onClick={() => onChange(current.title)}
        >
          {PRD_COPY.compose.changeSection}
        </button>
      )}
      <div className="ui-prd-doc-nav">
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={at === 0}
          onClick={() => setAt((i) => Math.max(0, i - 1))}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          {copy.previous}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={at >= sections.length - 1}
          onClick={() => setAt((i) => Math.min(sections.length - 1, i + 1))}
        >
          {copy.next}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </DetailSheet>
  );
}
