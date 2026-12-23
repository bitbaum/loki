"use client";

import Link from "next/link";
import { useState } from "react";
import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import { formatViewerDateTime } from "@/lib/dates";
import { AI_TOOL_NAMES } from "@/lib/project-sessions";
import { GRADE_WORDS, type PromptGrade } from "@/lib/prompts/outcome";
import type { CommitView, PromptTraceData, PromptView } from "@/lib/prompts/view";
import { cn } from "@/lib/utils";

const copy = PRD_COPY.trace;

const GRADE_DOT: Record<PromptGrade, string> = {
  delivered: "ui-dot-positive",
  committed: "ui-dot-neutral",
  checking: "ui-dot-warning",
  "needs-more": "ui-dot-warning",
  "no-commit": "ui-dot-neutral",
  working: "ui-dot-positive",
  unknown: "ui-dot-neutral",
};
const CHECK_WORDS = {
  passed: "checks passed",
  failed: "checks failed",
  running: "checks running",
  none: "no checks of its own",
} as const;
const HOW = { typed: "typed", sent: "sent", queued: "queued", scheduled: "scheduled" } as const;
const SENDER = { person: "You", agent: "Another agent", loki: "Loki" } as const;

function When({ at }: { at: string }) {
  return <time dateTime={at}>{formatViewerDateTime(at)}</time>;
}

function Commit({ commit }: { commit: CommitView }) {
  const label = `${commit.sha.slice(0, 8)} ${commit.subject}`;
  return (
    <li className="ui-trace-commit">
      {commit.url ? (
        <a href={commit.url} target="_blank" rel="noreferrer">
          {label}
        </a>
      ) : (
        <span>{label}</span>
      )}
      <span className="ui-trace-meta">
        <When at={commit.at} />
        {commit.checks &&
          (commit.url && commit.checks !== "none" ? (
            <a href={`${commit.url}/checks`} target="_blank" rel="noreferrer">
              {CHECK_WORDS[commit.checks]}
            </a>
          ) : (
            <span>{CHECK_WORDS[commit.checks]}</span>
          ))}
        {commit.promptBy === "time" && <span>{copy.byTime}</span>}
      </span>
    </li>
  );
}

function ItemsEditor({
  projectId,
  prompt,
  onDone,
}: {
  projectId: string;
  prompt: PromptView;
  onDone: (saved: boolean) => void;
}) {
  const [value, setValue] = useState(prompt.items.join(", "));
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/prompts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.id, items: value }),
      });
      if (res.ok) return onDone(true);
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setProblem(body?.error ?? copy.failed);
    } catch {
      setProblem(copy.failed);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="ui-trace-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label>
        <span className="ui-trace-meta">{copy.editWhy}</span>
        <input
          className="ui-input min-h-11 w-full"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      {problem && <p role="alert">{problem}</p>}
      <span className="flex gap-2">
        <button type="submit" className="ui-btn-secondary min-h-11" disabled={saving}>
          {copy.save}
        </button>
        <button type="button" className="ui-btn-ghost min-h-11" onClick={() => onDone(false)}>
          {copy.cancel}
        </button>
      </span>
    </form>
  );
}

const LONG = 280;

function Prompt({
  projectId,
  prompt,
  onChanged,
}: {
  projectId: string;
  prompt: PromptView;
  onChanged: () => void;
}) {
  const [whole, setWhole] = useState(false);
  const [editing, setEditing] = useState(false);
  const long = prompt.text.length > LONG;
  return (
    <li className="ui-trace-prompt">
      <p className="ui-trace-meta">
        <When at={prompt.at} />
        {prompt.sender && (
          <span>
            {SENDER[prompt.sender]}
            {prompt.how ? `, ${HOW[prompt.how]}` : ""}
          </span>
        )}
        <span>
          {[AI_TOOL_NAMES[prompt.tool] ?? prompt.tool, prompt.model, prompt.machine]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </p>
      <p className="ui-trace-text">
        {long && !whole ? `${prompt.text.slice(0, LONG).trimEnd()}…` : prompt.text}
      </p>
      {long && (
        <button type="button" className="ui-prd-report-toggle" onClick={() => setWhole((w) => !w)}>
          {whole ? copy.less : copy.whole}
        </button>
      )}
      <p className="ui-trace-outcome">
        <span className={cn("ui-dot", GRADE_DOT[prompt.grade])} aria-hidden="true" />
        {[GRADE_WORDS[prompt.grade], prompt.outcome].filter(Boolean).join(" · ")}
      </p>
      {editing ? (
        <ItemsEditor
          projectId={projectId}
          prompt={prompt}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onChanged();
          }}
        />
      ) : (
        <p className="ui-trace-meta">
          <span>
            {prompt.items.length ? `${copy.items}: ${prompt.items.join(", ")}` : copy.noItems}
          </span>
          <button type="button" className="ui-trace-link" onClick={() => setEditing(true)}>
            {copy.edit}
          </button>
          {prompt.sessionUrl && (
            <Link href={prompt.sessionUrl} className="ui-trace-link">
              {copy.session}
            </Link>
          )}
          {prompt.runId && (
            <Link
              href={`/projects/${projectId}/watch?run=${prompt.runId}`}
              className="ui-trace-link"
            >
              {copy.run}
            </Link>
          )}
        </p>
      )}
      {prompt.commits.length > 0 && (
        <ul className="ui-trace-commits">
          {prompt.commits.map((c) => (
            <Commit key={c.sha} commit={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="ui-trace-failed">
      <p>{copy.failed}</p>
      <button type="button" className="ui-btn-secondary min-h-11" onClick={onRetry}>
        {copy.retry}
      </button>
    </div>
  );
}

/** What was asked of this project's sessions, newest first (redesign PRD R138.1). */
export function PromptHistory({ projectId }: { projectId: string }) {
  const [before, setBefore] = useState<string | null>(null);
  const { data, loading, error, refetch } = useFetch<PromptTraceData>(
    `/api/v1/projects/${projectId}/prompts${before ? `?before=${encodeURIComponent(before)}` : ""}`,
    // A prompt sent now is here within ten seconds; an older page stands still.
    { intervalMs: before ? undefined : 8_000 },
  );
  const last = data?.prompts.at(-1);
  return (
    <section className="ui-trace" aria-label={copy.history}>
      <p className="ui-trace-meta">{copy.historyWhy}</p>
      {error && !data ? (
        <Failed onRetry={refetch} />
      ) : !data ? (
        <p role="status">{loading ? copy.loading : null}</p>
      ) : data.prompts.length === 0 ? (
        <p>{copy.noHistory}</p>
      ) : (
        <ul className="ui-trace-list">
          {data.prompts.map((p) => (
            <Prompt key={p.id} projectId={projectId} prompt={p} onChanged={refetch} />
          ))}
        </ul>
      )}
      <span className="flex gap-2">
        {before && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => setBefore(null)}
          >
            Newest
          </button>
        )}
        {data?.more && last && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => setBefore(new Date(Date.parse(last.at) - 1).toISOString())}
          >
            {copy.older}
          </button>
        )}
      </span>
    </section>
  );
}

/** One PRD item back to its reasons and on to its work (R138.3, R138.4). */
export function ItemTrace({
  projectId,
  slug,
  item,
  onRead,
}: {
  projectId: string;
  slug: string;
  item: string;
  /** Opens the PRD at the section the item is written in. */
  onRead: (section: number) => void;
}) {
  const { data, error, refetch } = useFetch<PromptTraceData>(
    `/api/v1/projects/${projectId}/prompts?item=${encodeURIComponent(item)}&slug=${encodeURIComponent(slug)}`,
  );
  if (error && !data) return <Failed onRetry={refetch} />;
  if (!data)
    return (
      <p className="ui-prd-sheet-text" role="status">
        {copy.loading}
      </p>
    );
  const origin = data.origin;
  return (
    <>
      <section data-item-sources>
        <h3 className="ui-prd-sheet-heading">{copy.sources}</h3>
        {!origin?.sources.length ? (
          <p className="ui-prd-sheet-text">{copy.noSources}</p>
        ) : (
          origin.sources.map((s, i) =>
            s.kind === "words" ? (
              <figure key={i} className="ui-trace-words">
                <blockquote>{s.quote}</blockquote>
                <figcaption>{copy.words(s.who, s.when)}</figcaption>
              </figure>
            ) : s.kind === "asked" ? (
              <p key={i} className="ui-prd-sheet-text">
                {copy.asked(s.who, s.when)}
              </p>
            ) : (
              <figure key={i} className="ui-trace-words">
                <p>{s.text}</p>
                <figcaption>{copy.found(s.when)}</figcaption>
              </figure>
            ),
          )
        )}
        {origin && origin.named.length > 0 && (
          <p className="ui-trace-meta">{`${copy.named}: ${origin.named.join(", ")}`}</p>
        )}
        {origin?.section && (
          <button
            type="button"
            className="ui-prd-report-toggle"
            onClick={() => onRead(origin.section!.index)}
          >
            {copy.read}
          </button>
        )}
      </section>
      <section data-item-work>
        <h3 className="ui-prd-sheet-heading">{copy.work}</h3>
        {data.prompts.length === 0 && data.loose.length === 0 && (
          <p className="ui-prd-sheet-text">{copy.noWork}</p>
        )}
        {data.prompts.length > 0 && (
          <ul className="ui-trace-list">
            {data.prompts.map((p) => (
              <Prompt key={p.id} projectId={projectId} prompt={p} onChanged={refetch} />
            ))}
          </ul>
        )}
        {data.loose.length > 0 && (
          <>
            <p className="ui-trace-meta">{copy.loose}</p>
            <ul className="ui-trace-commits">
              {data.loose.map((c) => (
                <Commit key={c.sha} commit={c} />
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
