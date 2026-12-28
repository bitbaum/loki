"use client";

import { WhereFrom } from "@/components/ui/where-from";
import { useState } from "react";
import { MACHINES_COPY } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import type { CleanupAnswer } from "@/lib/machines/cleanup-answer";
import type { CleanupKind, CleanupPlan } from "@/lib/machines/cleanup-plan";
import {
  CLEANUP_KIND_WORDS,
  bytesWords,
  cleanupWords,
  type CleanupRecord,
} from "@/lib/machines/cleanup-record";
import { ownerClock } from "@/lib/status/model";

const C = MACHINES_COPY.cleanup;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask the machine and wait for its answer: reading every folder takes minutes. */
async function ask(body: {
  machine: string;
  computer?: string;
  planId?: string;
  only?: "program";
}): Promise<CleanupAnswer> {
  const failed = (error: string): CleanupAnswer => ({ status: "error", error });
  const r = await postJson("/api/machines/cleanup", body).catch(() => null);
  const sent = (await r?.json().catch(() => null)) as { resultUrl?: string; error?: string } | null;
  if (!r?.ok || !sent?.resultUrl) return failed(sent?.error ?? C.noAnswer);
  const until = Date.now() + C.waitMs;
  while (Date.now() < until) {
    await pause(2000);
    const got = (await fetch(sent.resultUrl)
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as CleanupAnswer | null;
    if (got && got.status !== "pending") return got;
  }
  return failed(C.noAnswer);
}

/** Things of one kind, with what they are and what they hold. */
function Group({ kind, items }: { kind: CleanupKind; items: CleanupPlan["remove"] }) {
  const words = CLEANUP_KIND_WORDS[kind];
  const bytes = items.reduce((n, i) => n + i.bytes, 0);
  return (
    <details className="ui-cleanup-group">
      <summary>
        <span className="min-w-0 flex-1">
          <span className="block text-text-primary">
            {words.title} · {items.length}
          </span>
          <span className="block text-xs text-text-tertiary">{words.why}</span>
        </span>
        {bytes > 0 && <span className="shrink-0">{bytesWords(bytes)}</span>}
      </summary>
      <ul className="ui-machine-census">
        {items.map((i) => (
          <li key={i.id}>
            <span className="ui-machine-census-folder">{i.path}</span>
            {i.bytes > 0 && <span>{bytesWords(i.bytes)}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Cleaning up a machine (redesign PRD 7.4): look, see everything that would
 * go and everything that stays with its reason, then confirm. Nothing is
 * removed by looking.
 */
export function CleanupPanel({
  machineId,
  computer,
  only,
  last,
  onDone,
}: {
  machineId: "cloud" | "local";
  /** Which of the person's computers is cleaned; no other one answers. */
  computer?: string;
  /** Only the programs left running there: the words say so. */
  only?: "program";
  last: CleanupRecord | null;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState<"look" | "clean" | null>(null);
  const [answer, setAnswer] = useState<CleanupAnswer | null>(null);
  const plan = answer?.status === "plan" ? answer.plan : null;
  const go = async (planId?: string) => {
    setBusy(planId ? "clean" : "look");
    try {
      setAnswer(
        await ask({
          machine: machineId,
          ...(computer ? { computer } : {}),
          ...(planId ? { planId } : only ? { only } : {}),
        }),
      );
      if (planId) onDone();
    } finally {
      setBusy(null);
    }
  };
  const words = only ? { ...C, ...MACHINES_COPY.programs } : C;
  const kinds = plan ? [...new Set(plan.remove.map((r) => r.kind))] : [];
  return (
    <section className="flex flex-col gap-2" aria-label={words.title}>
      <div>
        <h3 className="ui-machine-engines-title">
          {words.title} <WhereFrom of="machine-cleanup" readAt={last?.at ?? null} />
        </h3>
        <p className="text-xs text-text-tertiary">
          {last && answer?.status !== "done"
            ? `${ownerClock(Date.parse(last.at))}: ${cleanupWords(last)}`
            : words.why}
        </p>
      </div>

      {plan && (
        <>
          {plan.remove.length === 0 ? (
            <p className="text-sm text-text-secondary">{words.nothing}</p>
          ) : (
            <>
              <p className="text-sm text-text-secondary">
                {only
                  ? MACHINES_COPY.programs.would(plan.remove.length)
                  : C.would(plan.remove.length, bytesWords(plan.bytes))}
              </p>
              <div>
                {kinds.map((kind) => (
                  <Group
                    key={kind}
                    kind={kind}
                    items={plan.remove.filter((r) => r.kind === kind)}
                  />
                ))}
              </div>
            </>
          )}
          {(plan.largest?.length ?? 0) > 0 && (
            <details className="ui-cleanup-group">
              <summary>
                <span className="min-w-0 flex-1">
                  <span className="block text-text-primary">{C.largest}</span>
                  <span className="block text-xs text-text-tertiary">{C.largestWhy}</span>
                </span>
              </summary>
              <ul className="ui-machine-census">
                {plan.largest!.map((l) => (
                  <li key={l.path}>
                    <span className="ui-machine-census-folder">{l.path}</span>
                    <span>{bytesWords(l.bytes)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {plan.kept.length > 0 && (
            <details className="ui-cleanup-group">
              <summary>
                <span className="min-w-0 flex-1 text-text-primary">
                  {C.stays} · {plan.kept.length}
                </span>
              </summary>
              <ul className="ui-machine-census">
                {plan.kept.map((k) => (
                  <li key={k.path}>
                    <span className="ui-machine-census-folder">{k.path}</span>
                    <span>
                      {[k.why, k.bytes === null ? null : bytesWords(k.bytes)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {answer && answer.status !== "plan" && (
        <p className="text-sm text-text-secondary" role="status">
          {answer.status === "done"
            ? only
              ? MACHINES_COPY.programs.closed(answer.record)
              : cleanupWords(answer.record)
            : answer.status === "pending"
              ? null
              : answer.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {plan && plan.remove.length > 0 && (
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy !== null}
            onClick={() => go(plan.id)}
          >
            {busy === "clean" ? words.cleaning : words.confirm(plan.remove.length)}
          </button>
        )}
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy !== null}
          onClick={() => go()}
        >
          {busy === "look" ? words.looking : plan ? words.again : words.look}
        </button>
      </div>
    </section>
  );
}
