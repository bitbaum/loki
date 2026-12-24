"use client";

import { useState } from "react";
import type { GuestWorkResponse } from "@/app/api/machines/guest-work/route";
import type { GuestJobsResponse } from "@/app/api/machines/guest-work/jobs/route";
import type { GuestJobResponse } from "@/app/api/machines/guest-work/jobs/[id]/route";
import { Fold } from "@/components/ui/fold";
import { List, ListRow } from "@/components/ui/list-row";
import { GUEST_WORK_COPY, jobReasonWords, jobStateWords, sealWords } from "@/config/guest-work";
import { usePoll } from "@/hooks/use-poll";
import { patchJson, postJson } from "@/lib/api/fetch";
import { timeAgo } from "@/lib/dates";
import { GUEST_LIMITS, isOpenJob } from "@/lib/guest-work/contract";
import type { GuestJobView } from "@/lib/guest-work/views";
import type { GuestShare } from "@/lib/machines/shares";

const API = "/api/machines/guest-work";
const O = GUEST_WORK_COPY.owner;
const G = GUEST_WORK_COPY.guest;
const POLL_MS = 3_000;

/** The answer's own words when it has some, never a raw failure. */
async function problemOf(send: Promise<Response>): Promise<string | null> {
  const res = await send.catch(() => null);
  if (res?.ok) return null;
  const body = (await res?.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? GUEST_WORK_COPY.failed;
}

const act = (id: string, action: "allow" | "refuse" | "stop") =>
  problemOf(patchJson(`${API}/jobs/${id}`, { action }));

const dotOf = (job: GuestJobView) =>
  job.state === "running"
    ? "positive"
    : job.state === "failed"
      ? "negative"
      : job.state === "waiting"
        ? "warning"
        : undefined;

function Problem({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="text-sm text-status-warning" role="alert">
      {text}
    </p>
  );
}

function JobRow({
  job,
  who,
  onOpen,
}: {
  job: GuestJobView;
  who?: string;
  onOpen: (id: string) => void;
}) {
  const at = Date.parse(job.finishedAt ?? job.createdAt);
  return (
    <ListRow
      title={job.command.split("\n")[0]}
      secondary={[jobStateWords(job), who].filter(Boolean).join(" · ")}
      status={dotOf(job)}
      trailing={timeAgo(at)}
      onClick={() => onOpen(job.id)}
      chevron
    />
  );
}

/** One job: what was run, how it goes, and everything it printed. */
function OneJob({ id, onBack }: { id: string; onBack: () => void }) {
  const [over, setOver] = useState(false);
  const { data, error, refetch } = usePoll<GuestJobResponse>(
    `${API}/jobs/${id}`,
    over ? 60_000 : POLL_MS,
  );
  const [note, setNote] = useState<string | null>(null);
  const job = data?.job;
  if (job && !isOpenJob(job.state) && !over) setOver(true);
  return (
    <div className="flex flex-col gap-3">
      <button type="button" className="ui-btn-ghost min-h-11 self-start px-0" onClick={onBack}>
        {G.back}
      </button>
      {!job ? (
        <p className="text-sm text-text-tertiary" role="status">
          {error ? GUEST_WORK_COPY.failed : "Loading the job…"}
        </p>
      ) : (
        <>
          <pre className="ui-code-surface break-words">{job.command}</pre>
          {job.repo && (
            <p className="break-words text-sm text-text-secondary">
              {[job.repo, job.ref].filter(Boolean).join(" · ")}
            </p>
          )}
          <p className="text-sm text-text-primary" role="status">
            {jobStateWords(job)}
          </p>
          {jobReasonWords(job.reason) && (
            <p className="text-sm text-text-secondary">{jobReasonWords(job.reason)}</p>
          )}
          <pre className="ui-code-surface break-words" aria-label={O.output}>
            {data.output || G.noOutput}
          </pre>
          {isOpenJob(job.state) && !job.stopping && (
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() =>
                void act(id, "stop").then((problem) => {
                  setNote(problem);
                  refetch();
                })
              }
            >
              {G.stop}
            </button>
          )}
          <Problem text={note} />
        </>
      )}
    </div>
  );
}

/** The owner's side, on one of their own computers: may guests run work here,
 *  can it seal that work off, what waits for a yes, what runs, what ran. */
export function GuestWorkPanel({ computer }: { computer: string }) {
  const { data, error, refetch } = usePoll<GuestWorkResponse>(
    `${API}?computer=${encodeURIComponent(computer)}`,
    POLL_MS,
  );
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async (send: Promise<string | null>) => {
    setBusy(true);
    setNote(await send);
    setBusy(false);
    refetch();
  };
  const turn = (on: boolean) => run(problemOf(patchJson(API, { computer, on })));

  if (open) return <OneJob id={open} onBack={() => setOpen(null)} />;
  if (!data)
    return error ? (
      <Problem text={GUEST_WORK_COPY.failed} />
    ) : (
      <p className="text-sm text-text-tertiary" role="status">
        Reading guest work…
      </p>
    );
  const waiting = data.jobs.filter((j) => j.state === "waiting");
  const going = data.jobs.filter((j) => j.state === "running" || j.state === "queued");
  const earlier = data.jobs.filter((j) => !isOpenJob(j.state));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-text-primary">{O.on}</span>
          <span className="block text-sm text-text-secondary" role="status">
            {sealWords(data.on, data.seal, data.online)}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={data.on}
          aria-label={O.on}
          className={data.on ? "ui-switch ui-switch-on" : "ui-switch"}
          disabled={busy}
          onClick={() => void turn(!data.on)}
        />
      </div>
      {!data.on && <p className="text-sm text-text-tertiary">{O.onNote}</p>}
      {data.on && data.seal && !data.seal.ready && (
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void turn(true)}
        >
          {O.checkAgain}
        </button>
      )}

      {waiting.length > 0 && (
        <ul className="flex flex-col gap-4" aria-label={O.waiting}>
          {waiting.map((job) => (
            <li key={job.id} className="flex flex-col gap-2">
              <p className="text-sm text-text-secondary">{`${job.who} wants to run`}</p>
              <pre className="ui-code-surface break-words">{job.command}</pre>
              {job.repo && (
                <p className="break-words text-sm text-text-secondary">
                  {[job.repo, job.ref].filter(Boolean).join(" · ")}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  className="ui-btn-primary min-h-11 flex-1"
                  disabled={busy}
                  onClick={() => void run(act(job.id, "allow"))}
                >
                  {O.yes}
                </button>
                <button
                  type="button"
                  className="ui-btn-secondary min-h-11 flex-1"
                  disabled={busy}
                  onClick={() => void run(act(job.id, "refuse"))}
                >
                  {O.no}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {going.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label={O.running}>
          {going.map((job) => (
            <li key={job.id} className="flex items-center justify-between gap-3">
              <button
                type="button"
                className="ui-btn-ghost min-h-11 min-w-0 flex-1 justify-start px-0 text-left"
                onClick={() => setOpen(job.id)}
              >
                <span className="min-w-0">
                  <span className="block truncate text-text-primary">{job.command}</span>
                  <span className="block text-sm text-text-secondary">
                    {`${jobStateWords(job)} · ${job.who}`}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="ui-btn-secondary min-h-11 shrink-0"
                aria-label={`${O.stop}: ${job.command.slice(0, 60)}`}
                disabled={busy || job.stopping}
                onClick={() => void run(act(job.id, "stop"))}
              >
                {O.stop}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Problem text={note} />

      {earlier.length > 0 ? (
        <Fold title={O.history} note={String(earlier.length)}>
          <List aria-label={O.history}>
            {earlier.map((job) => (
              <JobRow key={job.id} job={job} who={job.who} onOpen={setOpen} />
            ))}
          </List>
        </Fold>
      ) : (
        data.jobs.length === 0 &&
        data.on && <p className="text-sm text-text-tertiary">{O.nothing}</p>
      )}
      <p className="text-sm text-text-tertiary">
        {O.truth} {O.truthPackages}
      </p>
    </div>
  );
}

/** The guest's side, on one computer shared with them. */
export function GuestJobs({ share }: { share: GuestShare }) {
  const { data, refetch } = usePoll<GuestJobsResponse>(
    `${API}/jobs?share=${encodeURIComponent(share.id)}`,
    POLL_MS,
  );
  const [open, setOpen] = useState<string | null>(null);
  const [command, setCommand] = useState("");
  const [repo, setRepo] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setNote(null);
    const res = await postJson(`${API}/jobs`, {
      share: share.id,
      command,
      repo: repo.trim() || null,
      ref: ref.trim() || null,
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      error?: string;
      job?: GuestJobView;
    } | null;
    setBusy(false);
    refetch();
    if (res?.ok && body?.job) setOpen(body.job.id);
    else setNote(body?.error ?? GUEST_WORK_COPY.failed);
  };

  if (open) return <OneJob id={open} onBack={() => setOpen(null)} />;
  const jobs = data?.jobs ?? [];
  return (
    <div className="flex flex-col gap-4">
      {share.runs ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="flex flex-col gap-1 text-sm text-text-secondary">
            {G.command}
            <textarea
              className="ui-input min-h-24 font-mono"
              value={command}
              placeholder={G.commandHint}
              maxLength={GUEST_LIMITS.commandChars}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => setCommand(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-text-secondary">
            {G.repo}
            <input
              className="ui-input"
              inputMode="url"
              autoCapitalize="none"
              autoComplete="off"
              value={repo}
              placeholder={G.repoHint}
              onChange={(e) => setRepo(e.target.value)}
            />
          </label>
          {repo.trim() && (
            <label className="flex flex-col gap-1 text-sm text-text-secondary">
              {G.ref}
              <input
                className="ui-input"
                autoCapitalize="none"
                autoComplete="off"
                value={ref}
                onChange={(e) => setRef(e.target.value)}
              />
              <span className="text-xs text-text-tertiary">{G.noHistory}</span>
            </label>
          )}
          <p className="text-sm text-text-primary">{G.warn}</p>
          <button
            type="submit"
            className="ui-btn-primary min-h-11"
            disabled={busy || !command.trim()}
          >
            {busy ? G.sending : G.run}
          </button>
          <Problem text={note} />
          <p className="text-sm text-text-tertiary">
            {G.room} {share.packages ? G.packages : G.noPackages}
          </p>
        </form>
      ) : (
        <p className="text-sm text-text-primary">{G.notReady}</p>
      )}
      {jobs.length > 0 ? (
        <List aria-label={G.jobs}>
          {jobs.map((job) => (
            <JobRow key={job.id} job={job} onOpen={setOpen} />
          ))}
        </List>
      ) : (
        data && share.runs && <p className="text-sm text-text-tertiary">{G.none}</p>
      )}
    </div>
  );
}
