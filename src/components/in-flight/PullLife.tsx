"use client";

import Link from "next/link";
import { useFetch } from "@/hooks/use-fetch";
import { failedWords } from "@/lib/ci-failed-tests";
import { formatViewerDateTime } from "@/lib/dates";
import type { PullLifeRead } from "@/app/api/in-flight/checks/route";

const STATE = {
  failed: { word: "Failed", dot: "ui-dot ui-dot-negative" },
  running: { word: "Running", dot: "ui-dot ui-dot-positive" },
  waiting: { word: "Waiting", dot: "ui-dot ui-dot-warning" },
} as const;

/**
 * A pull request's life in one place (R94): when it opened and into which
 * branch, the checks with the tests that failed by name and the computer they
 * ran on, the session working on it, and what holds it back.
 */
export function PullLife({ repo, pr }: { repo: string; pr: number }) {
  const { data, error } = useFetch<PullLifeRead>(
    `/api/in-flight/checks?repo=${encodeURIComponent(repo)}&pr=${pr}`,
  );
  if (error) return <p className="text-sm text-text-tertiary">{error}</p>;
  if (!data) return <p className="text-sm text-text-tertiary">Reading its checks on GitHub…</p>;
  const told = data.checks.filter((c) => c.state in STATE);
  const passed = data.checks.filter((c) => c.state === "passed").length;
  const hold = data.labels.find((l) => /^(hold|do not merge|wip|blocked)$/i.test(l));
  const otherBase = data.defaultBranch && data.base !== data.defaultBranch;
  return (
    <div>
      <p className="ui-kicker">Its checks</p>
      <ul className="mt-1 flex flex-col gap-1 text-sm">
        {told.map((c) => {
          const { word, dot } = STATE[c.state as keyof typeof STATE];
          return (
            <li key={c.id} className="flex items-baseline gap-2">
              <span className={`${dot} shrink-0`} aria-hidden="true" />
              <span className="min-w-0 break-words">
                {word}: {failedWords(c.name, c.failedTests)}
                {c.runner && <span className="text-text-tertiary"> · on {c.runner}</span>}
              </span>
            </li>
          );
        })}
        <li className="text-text-tertiary">
          {data.checks.length ? `${passed} of ${data.checks.length} passed` : "No check has run."}
        </li>
      </ul>
      <p className="mt-2 text-sm text-text-secondary">
        {data.openedAt && `Opened ${formatViewerDateTime(data.openedAt)}, `}
        into {data.base}
        {otherBase && `, not ${data.defaultBranch}`}.
        {hold && ` The label "${hold}" keeps it from merging.`}
      </p>
      {data.sessions.map((s) => (
        <p key={s.url} className="mt-1 text-sm">
          <Link href={s.url} className="underline underline-offset-2">
            {s.title}
          </Link>{" "}
          {s.live ? "is working on this branch." : "worked on this branch."}
        </p>
      ))}
    </div>
  );
}
