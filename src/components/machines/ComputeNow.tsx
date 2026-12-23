import { List, ListRow } from "@/components/ui/list-row";
import { WhereFrom } from "@/components/ui/where-from";
import { Section } from "@/components/ui/section-heading";
import type { MachinesResponse } from "@/app/api/machines/route";
import type { AwarenessPicture } from "@/lib/awareness/picture";
import { aiToolLabel, computeNow, idleWords, waitingWords } from "@/lib/awareness/compute-now";
import { bestNextStep } from "@/lib/awareness/next-step";
import { shownCiJobs } from "@/lib/ci-jobs";
import { elapsedLabel } from "@/lib/dispatch-status";
import { projectTitle } from "@/lib/project-display";
import { formatReset } from "@/lib/tool-state-label";

/**
 * What needs a look on the machines, in plain rows: an AI tool that has run
 * out and when it comes back, work that waits, and AI tools nobody started
 * from Loki. It was one paragraph per fact, with folders, tool ids and a line
 * for every project whose PRD could not be read (R133 item 4).
 */
export function NowOnCompute({
  picture,
  machineName,
  restartWaiting = null,
  checks,
  whereNext = null,
}: {
  /** Where a new job would run, in the capacity summary's words. */
  whereNext?: string | null;
  picture: AwarenessPicture;
  machineName: (channel: string) => string;
  /** Sessions a runner update is waiting for; null when none is pending. */
  restartWaiting?: string[] | null;
  /** Runs on GitHub now, and whether GitHub could be read: they are work too. */
  checks: { live: number; read: boolean };
}) {
  const now = computeNow(picture);
  const idleLine = idleWords(picture, checks);
  const quiet = !now.tools.length && !now.waiting.length && !now.outside && !restartWaiting?.length;
  const step = bestNextStep(picture, whereNext);
  if (quiet && !step && !now.projects.length && picture.runningAnywhere) return null;
  return (
    <>
      {step && (
        <Section title="Best next step" right={<WhereFrom of="next-step" />}>
          <List aria-label="Best next step">
            <ListRow href={step.href} title={step.title} secondary={step.why} chevron />
          </List>
        </Section>
      )}
      <Section title="What is going on" right={<WhereFrom of="going-on" />}>
        {quiet ? (
          <p className="ui-home-none">
            {picture.runningAnywhere ? "Nothing waits, and no AI tool is short." : idleLine}
          </p>
        ) : (
          <List aria-label="What is going on">
            {!picture.runningAnywhere && <ListRow title={idleLine} />}
            {restartWaiting?.length ? (
              <ListRow
                href="/terminal"
                status="warning"
                title={`Waiting to restart because of ${restartWaiting.join(", ")}`}
                secondary="Loki Cloud updates itself when they finish. Nothing is stopped for it."
                chevron
              />
            ) : null}
            {now.tools.map((tool) => {
              const reset = formatReset(tool.resetsAt);
              return (
                <ListRow
                  key={`${tool.machine}-${tool.id}`}
                  href="/compute/ai"
                  status={tool.state === "Out of limit" ? "negative" : "warning"}
                  title={`${aiToolLabel(tool.id)} · ${tool.state}`}
                  secondary={[
                    machineName(tool.machine),
                    tool.remaining ? `${Math.round(tool.remaining * 100)}% left` : null,
                    reset ? `back ${reset}` : "when it comes back is not reported",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  chevron
                />
              );
            })}
            {now.waiting.map((w) => (
              <ListRow
                key={w.project}
                href="/terminal"
                status="warning"
                title={projectTitle({ name: w.project })}
                secondary={waitingWords(w)}
                chevron
              />
            ))}
            {now.outside > 0 && (
              <ListRow
                title="Started outside Loki"
                secondary={`${now.outside} AI ${now.outside === 1 ? "tool is" : "tools are"} running that no project here started`}
              />
            )}
          </List>
        )}
      </Section>
      {now.projects.length > 0 && (
        <Section
          title="Your PRDs"
          link={{ href: "/projects", label: "All projects" }}
          right={<WhereFrom of="prds" />}
        >
          <List aria-label="Your PRDs">
            {now.projects.map((p) => (
              <ListRow
                key={p.key}
                title={projectTitle({ name: p.key })}
                secondary={
                  p.done === null ? `${p.left} left to build` : `${p.done} built · ${p.left} left`
                }
              />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}

type Job = MachinesResponse["ciJobs"][number];

function jobState(job: Job): {
  words: string;
  status: "positive" | "negative" | "warning" | "neutral";
} {
  if (job.status === "in_progress") return { words: "Running", status: "positive" };
  if (job.status !== "completed" && !job.conclusion) return { words: "Waiting", status: "warning" };
  if (job.conclusion === "success") return { words: "Passed", status: "neutral" };
  if (job.conclusion === "failure") return { words: "Failed", status: "negative" };
  if (job.conclusion === "cancelled") return { words: "Stopped", status: "neutral" };
  return { words: "Ended", status: "neutral" };
}

/** "Failed: unit (2/3) · 14m", "Running: check, unit (1/3) · 4m". */
function jobWords(job: Job, words: string): string {
  const parts = job.conclusion ? job.failed : job.running;
  const since = job.conclusion ? null : elapsedLabel(job.startedAt);
  return [parts?.length ? `${words}: ${parts.join(", ")}` : words, since]
    .filter(Boolean)
    .join(" · ");
}

/** Checks on GitHub (R94, R110): the ones running first, then the latest. */
export function CiJobs({
  jobs,
  error,
  readAt,
}: {
  jobs: readonly Job[];
  error: string | null;
  readAt: string;
}) {
  const shown = shownCiJobs(jobs);
  return (
    <Section title="CI" right={<WhereFrom of="ci" readAt={readAt} />}>
      {error && <p className="ui-home-none">{error}</p>}
      {shown.length > 0 ? (
        <List aria-label="CI">
          {shown.map((job) => {
            const state = jobState(job);
            return (
              <ListRow
                key={job.id}
                href={`https://github.com/${job.repo}/actions/runs/${job.id}`}
                external
                status={state.status}
                title={`${job.repo.split("/")[1] ?? job.repo} · ${job.name}`}
                secondary={[jobWords(job, state.words), job.pr ? `PR #${job.pr}` : null, job.runner]
                  .filter(Boolean)
                  .join(" · ")}
              />
            );
          })}
        </List>
      ) : (
        !error && <p className="ui-home-none">No checks have run on GitHub lately.</p>
      )}
    </Section>
  );
}

/** Each live product's share of the server: its limits, and the swap it holds. */
export function LiveProducts({
  swap,
  limits,
  readAt,
}: {
  /** When the server last reported. */
  readAt: string | null;
  swap: NonNullable<MachinesResponse["productSwap"]>;
  limits: MachinesResponse["productLimits"];
}) {
  if (!swap.length && !limits.length) return null;
  const held = [...swap].sort((a, b) => (b.swapMb ?? -1) - (a.swapMb ?? -1));
  return (
    <Section title="Swap by product" right={<WhereFrom of="product-swap" readAt={readAt} />}>
      {held.length > 0 ? (
        <dl className="ui-compute-table">
          {held.map((row) => (
            <div key={row.unit}>
              <dt>{row.unit}</dt>
              <dd>
                {row.swapMb === null ? "Not reported" : `${row.swapMb} MB`}
                {row.grewMb ? ` · grew by ${row.grewMb} MB in the last six hours` : ""}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="ui-home-none">Loki Cloud has not reported swap by product yet.</p>
      )}
      {limits.length > 0 && (
        <details className="ui-compute-limits">
          <summary>The most each may use</summary>
          <p className="ui-trace-meta">
            Set for each product <WhereFrom of="product-limits" />
          </p>
          <dl className="ui-compute-table">
            {limits.map((row) => (
              <div key={row.unit}>
                <dt>{row.unit}</dt>
                <dd>
                  {row.memoryMax} memory · {row.cpuQuota} CPU
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </Section>
  );
}
