"use client";

import { useCallback, useEffect, useState } from "react";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { getJson, putJson } from "@/lib/api/fetch";
import { firstLineOf, removeFromQueue, runFirst } from "@/lib/project-queue";

type QueueResult = { queue: string[]; revision: number };

/** How often a write is retried against a newer queue before it gives up. */
const WRITE_ATTEMPTS = 3;

/**
 * "Up next": the work already lined up for this project, in the order it will
 * start. The plan's steps are added to it; here a person can take one out or
 * have it run first. Shown only while something is in it.
 *
 * The server's queue is the one copy. A write names the revision it read, and
 * when somebody else changed the queue meanwhile it is applied again on top of
 * theirs, so neither change is lost.
 */
export function ProjectQueue({ workspaceKey }: { workspaceKey: string }) {
  const url = `/api/beacon/queue/${encodeURIComponent(workspaceKey)}`;
  const [state, setState] = useState<QueueResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getJson<QueueResult>(url)
      .then((result) => {
        if (cancelled || !Array.isArray(result.queue)) return;
        setState({ queue: result.queue, revision: result.revision });
      })
      .catch(() => {
        // Nothing to show without it, and the page has nothing to repair.
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const change = useCallback(
    async (apply: (queue: string[]) => string[]) => {
      if (!state) return;
      setBusy(true);
      setError(null);
      let base = state;
      try {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
          const queue = apply(base.queue);
          const response = await putJson(url, { queue, expectedRevision: base.revision });
          if (response.ok) {
            const saved = (await response.json()) as { revision: number };
            setState({ queue, revision: saved.revision });
            return;
          }
          if (response.status !== 409) break;
          const current = (await response.json()) as QueueResult;
          base = { queue: current.queue, revision: current.revision };
        }
        setState(base);
        setError("That did not save. Try again.");
      } catch {
        setError("That did not save. Check your connection and try again.");
      } finally {
        setBusy(false);
      }
    },
    [state, url],
  );

  if (!state || (state.queue.length === 0 && !error)) return null;

  return (
    <Section title="Up next">
      <List aria-label="Up next">
        {state.queue.map((prompt, index) => (
          <ListRow
            key={`${index}:${prompt}`}
            title={firstLineOf(prompt)}
            secondary={index === 0 ? "Starts when the project is free" : undefined}
            menu={
              <span className="flex items-center">
                {index > 0 && (
                  <button
                    type="button"
                    className="ui-btn-ghost min-h-11 px-2 text-sm"
                    disabled={busy}
                    onClick={() => void change((queue) => runFirst(queue, prompt))}
                  >
                    Do first
                  </button>
                )}
                <button
                  type="button"
                  className="ui-btn-ghost min-h-11 px-2 text-sm"
                  disabled={busy}
                  aria-label={`Remove ${firstLineOf(prompt)}`}
                  onClick={() => void change((queue) => removeFromQueue(queue, prompt))}
                >
                  Remove
                </button>
              </span>
            }
          />
        ))}
      </List>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </Section>
  );
}
