"use client";

import { useState } from "react";
import type { LeftEverywhereResponse } from "@/app/api/left-behind/route";
import { EmptyState } from "@/components/ui/empty-state";
import { WALK_COPY } from "@/config/walkthrough";
import { useFetch } from "@/hooks/use-fetch";
import { LEFT_AFTER_DAYS } from "@/lib/left-behind/model";
import { LeftRow } from "./LeftBehind";

const L = WALK_COPY.left;
const PAGE = 20;

/** One list of what nobody touched for 14 days, across all projects (R941). */
export function LeftEverywhere() {
  const { data, error, refetch } = useFetch<LeftEverywhereResponse>("/api/left-behind", {
    timeoutMs: 120_000,
  });
  const [shown, setShown] = useState(PAGE);
  // Decided here: gone at once, without reading every project again.
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());

  if (error)
    return (
      <EmptyState
        title={L.everywhere.failed}
        action={
          <button type="button" className="ui-btn-secondary min-h-11" onClick={refetch}>
            {L.everywhere.retry}
          </button>
        }
      />
    );
  if (!data)
    return (
      <p className="text-text-secondary text-sm" role="status">
        {L.everywhere.reading}
      </p>
    );
  const keyed = data.open.map((t) => ({ t, key: `${t.projectId}/${t.kind}/${t.ref}` }));
  const open = keyed.filter(({ key }) => !decided.has(key));
  return (
    <div className="flex flex-col gap-3" data-left-everywhere>
      {open.length === 0 ? (
        <EmptyState title={L.none(LEFT_AFTER_DAYS)} />
      ) : (
        <>
          <p className="text-text-secondary max-w-prose text-sm">{L.why}</p>
          <ul className="flex flex-col">
            {open.slice(0, shown).map(({ t, key }) => (
              <LeftRow
                key={key}
                thing={t}
                project={t.project}
                projectId={t.projectId}
                startIn={t.tab}
                onDone={async () => setDecided((had) => new Set([...had, key]))}
              />
            ))}
          </ul>
          {open.length > shown && (
            <button
              type="button"
              className="ui-btn-ghost min-h-11 self-start"
              onClick={() => setShown((n) => n + PAGE)}
            >
              {L.everywhere.more(Math.min(PAGE, open.length - shown))}
            </button>
          )}
        </>
      )}
      {data.unread.length > 0 && (
        <p className="text-text-tertiary text-xs">{L.everywhere.unread(data.unread)}</p>
      )}
    </div>
  );
}
