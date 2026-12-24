"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { MarkdownText } from "@/components/ui/markdown-text";
import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import { versionOfFile } from "@/lib/prd/changes";
import type { PrdPageData } from "@/lib/prd/page-data";

/**
 * The PRD itself, to read (redesign PRD R5.6): its sections in a list, one
 * section on screen at a time, as written. A long PRD in one piece is not
 * something a phone shows; a section is.
 */
export function PrdDocument({
  projectId,
  slug,
  sections: own,
  startAt,
  part,
  version,
  onClose,
  onChange,
}: {
  projectId: string;
  slug: string;
  sections: PrdPageData["sections"];
  /** The section to open on: where an item is written. */
  startAt?: number;
  /** A heading in that section to scroll to. */
  part?: string;
  /** An earlier version, by its file name (R5.8). */
  version?: string;
  onClose: () => void;
  /** Offered to someone who may start work: change the section being read. */
  onChange?: (sectionTitle: string) => void;
}) {
  const copy = PRD_COPY.document;
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      own.findIndex((s) => s.index === startAt),
    ),
  );
  const [toPart, setToPart] = useState(part ?? "");
  const textRef = useRef<HTMLDivElement>(null);
  // An earlier version is asked for by its place: its own list comes with the text.
  const index = version ? at : (own[at] ?? own[0])?.index;
  const { data, loading, error } = useFetch<{
    section: { title: string; text: string };
    sections?: PrdPageData["sections"];
  }>(
    index === undefined
      ? null
      : `/api/v1/projects/${projectId}/prd?section=${index}&slug=${encodeURIComponent(slug)}${
          version ? `&version=${encodeURIComponent(version)}` : ""
        }`,
  );
  const sections = version ? (data?.sections ?? []) : own;
  const current = sections[at] ?? sections[0];
  const text = data?.section.text;
  const go = (next: number) => {
    setAt(next);
    setToPart("");
  };
  useEffect(() => {
    if (!text || !toPart) return;
    const wanted = toPart.replace(/\s+/g, " ");
    const headings = textRef.current?.querySelectorAll("h1,h2,h3,h4,h5,h6") ?? [];
    for (const heading of headings) {
      if (heading.textContent?.replace(/\s+/g, " ").trim() !== wanted) continue;
      heading.scrollIntoView({ block: "start" });
      return;
    }
  }, [text, toPart]);
  return (
    <DetailSheet
      title={version ? copy.earlier(versionOfFile(version)) : copy.title}
      subtitle={copy.sections(sections.length)}
      onClose={onClose}
      size="lg"
    >
      <label className="ui-prd-doc-pick">
        <span className="sr-only">{copy.pick}</span>
        <select
          className="ui-input min-h-11 w-full"
          value={at}
          onChange={(event) => go(Number(event.target.value))}
        >
          {sections.map((section, i) => (
            <option key={section.index} value={i}>
              {section.title}
            </option>
          ))}
        </select>
      </label>
      {(current?.parts?.length ?? 0) > 1 && (
        <label className="ui-prd-doc-pick">
          <span className="sr-only">{copy.part}</span>
          <select
            className="ui-input min-h-11 w-full"
            value={toPart}
            onChange={(event) => setToPart(event.target.value)}
          >
            <option value="">{copy.whole}</option>
            {current!.parts!.map((title, i) => (
              <option key={i} value={title}>
                {title}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && !data ? (
        <p className="ui-prd-note" role="status">
          {copy.loading}
        </p>
      ) : error || !data ? (
        <p className="ui-prd-note" role="alert">
          {copy.failed}
        </p>
      ) : (
        <div ref={textRef}>
          <MarkdownText text={data.section.text} className="ui-prd-doc" />
        </div>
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
          onClick={() => go(Math.max(0, at - 1))}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          {copy.previous}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={at >= sections.length - 1}
          onClick={() => go(Math.min(sections.length - 1, at + 1))}
        >
          {copy.next}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </DetailSheet>
  );
}
