"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Boxes } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { PageActionButton } from "@/components/ui/page-action";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/ui/section-heading";
import { List, ListRow } from "@/components/ui/list-row";
import { WhereFrom } from "@/components/ui/where-from";
import { usePoll } from "@/hooks/use-poll";
import { useFetch } from "@/hooks/use-fetch";
import type { MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { serverCount } from "@/lib/compute/server-count";
import { ciForCompute, computePageNow } from "@/lib/compute/page-now";
import { AddMachineDialog } from "@/components/machines/AddMachineDialog";
import { DisconnectHetzner } from "@/components/machines/HetznerAccount";
import { ComputeMachineCard, ComputeWatchServer } from "./ComputeMachineCard";
import { ComputeOpen } from "./ComputeOpen";
import { elapsedLabel } from "@/lib/dispatch-status";
import type { CronJob } from "@/lib/crons-shared";
import type { RobotWithAttributes } from "@/db/queries/robots";

type Preview = "loading" | "empty" | "error" | "offline" | null;

export function ComputePage() {
  const params = useSearchParams();
  const preview = previewOf(params.get("state"));
  const { data, loading, error, refetch } = usePoll<MachinesResponse>(
    preview === "loading" || preview === "error" ? null : "/api/machines",
    15_000,
  );
  const { data: cron } = useFetch<{ jobs?: CronJob[] }>("/api/crons");
  const { data: robots } = useFetch<{ robots?: RobotWithAttributes[] }>("/api/robots?limit=20");
  const [adding, setAdding] = useState<"any" | "key" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rent, setRent] = useState(false);

  const raw = preview === "offline" && data ? forceOffline(data) : data;
  const view = raw ? withNow(raw) : null;
  const openMachine = openId === "cloud" ? view?.loki : openId === "local" ? view?.computer : null;

  const addDialog = adding && (
    <AddMachineDialog
      servers={view?.servers}
      keyFirst={adding === "key"}
      onChange={refetch}
      onClose={() => setAdding(null)}
    />
  );

  if (preview === "loading" || (loading && !data && preview !== "error")) {
    return (
      <PageLayout title={C.title} subtitle="Loading your machines…">
        <div className="flex flex-col gap-3" role="status" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ui-card-shell min-h-24 p-4">
              <div className="h-4 w-1/3 rounded bg-surface-base" />
              <div className="mt-3 h-3 w-1/2 rounded bg-surface-base" />
            </div>
          ))}
        </div>
      </PageLayout>
    );
  }

  if (preview === "error" || error || (!loading && !data)) {
    return (
      <PageLayout
        title={C.title}
        action={<PageActionButton label={C.add.button} onClick={() => setAdding("any")} />}
      >
        <EmptyState
          title="Machines unavailable"
          action={
            <span className="flex flex-wrap justify-center gap-2">
              <button type="button" className="ui-btn-primary min-h-11" onClick={refetch}>
                Try again
              </button>
              <Link href="/activity" className="ui-btn-secondary min-h-11">
                Open Activity
              </Link>
            </span>
          }
        >
          Loki could not read your machines just now. Nothing was stopped or changed. Work that is
          running keeps running.
        </EmptyState>
        {addDialog}
      </PageLayout>
    );
  }

  if (!view) return null;

  const serversListed = serverCount(view);
  const empty = preview === "empty" || (!view.computer && !view.loki && view.known.length === 0);
  const offlineComputer = view.computer && !view.computer.online ? view.computer : null;
  const ci = ciForCompute(view.ciJobs ?? []);
  const gpus = [
    ...(view.computer?.gpus ?? []),
    ...(view.loki?.gpus ?? []),
    ...view.known.flatMap((m) => m.gpus ?? []),
  ];

  return (
    <PageLayout
      title={C.title}
      subtitle={empty ? "The computers your work runs on." : view.now.runningLine}
      action={<PageActionButton label={C.add.button} onClick={() => setAdding("any")} />}
    >
      {empty ? (
        <EmptyState
          title="No machines of your own yet"
          action={
            <button
              type="button"
              className="ui-btn-primary min-h-11"
              onClick={() => setAdding("any")}
            >
              Add a machine
            </button>
          }
        >
          Add your own computer to work with your files and your own AI tool subscriptions.
        </EmptyState>
      ) : (
        <>
          <Answers data={view} />
          {offlineComputer && (
            <p className="ui-mnext" role="status">
              <span className="min-w-0 flex-1">
                <strong>{offlineComputer.name} is offline.</strong> Work for it waits, or runs on
                Loki Cloud if you allow it. Open the laptop or start Loki Desktop to bring it back.
              </span>
            </p>
          )}
          {view.nextStep && (
            <p className="ui-mnext" role="status">
              <span className="min-w-0 flex-1">
                <strong>{view.nextStep.machine}:</strong> {view.nextStep.text}
              </span>
              <button
                type="button"
                className="ui-btn-secondary min-h-11 shrink-0 px-3 text-sm"
                onClick={() => setOpenId(view.nextStep?.machineId === "cloud" ? "cloud" : "local")}
              >
                Review
              </button>
            </p>
          )}

          <div className="ui-compute">
            <div className="ui-compute-main">
              {(view.computer || view.known.length > 0) && (
                <section className="ui-mgroup" aria-labelledby="compute-computers">
                  <h2 id="compute-computers" className="ui-mgroup-title">
                    Computers{" "}
                    <span>
                      {(view.computer ? 1 : 0) +
                        view.known.filter((m) => m.name !== view.computer?.name).length}
                    </span>{" "}
                    <WhereFrom of="computers" readAt={view.computer?.lastSeen ?? null} />
                  </h2>
                  {view.computer && (
                    <ComputeMachineCard machine={view.computer} onOpen={() => setOpenId("local")} />
                  )}
                  {view.known
                    .filter((m) => !view.computer || m.name !== view.computer.name)
                    .map((m) => (
                      <div key={m.id} className="ui-mrow p-4">
                        <p className="ui-mrow-name">{m.name ?? C.known.unnamed}</p>
                        <p className="ui-mrow-kind">
                          {m.online ? C.known.on : C.known.off(m.lastSeenAt)}
                        </p>
                      </div>
                    ))}
                </section>
              )}
              {!view.computer && view.role !== "client" && (
                <section className="ui-mgroup">
                  <h2 className="ui-mgroup-title">
                    Computers <WhereFrom of="computers" />
                  </h2>
                  <div className="ui-mrow ui-mrow-empty">
                    <p className="ui-mrow-name">{C.computer.title}</p>
                    <p className="ui-mrow-kind">{C.computer.why}</p>
                    <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
                      {C.computer.action}
                    </Link>
                  </div>
                </section>
              )}

              <section className="ui-mgroup" aria-labelledby="compute-servers">
                <h2 id="compute-servers" className="ui-mgroup-title">
                  Servers <span>{serversListed}</span>{" "}
                  <WhereFrom of="servers" readAt={view.readAt} />
                </h2>
                {view.loki && (
                  <ComputeMachineCard
                    machine={view.loki}
                    restartWaiting={view.restartWaiting}
                    onOpen={() => setOpenId("cloud")}
                  />
                )}
                {view.servers.connected &&
                  view.servers.ok &&
                  view.servers.list
                    .filter((s) => !s.usedByLoki)
                    .map((s) => <ComputeWatchServer key={s.id} server={s} />)}
                {view.servers.connected && (
                  <div className="ui-mrow">
                    <div className="flex flex-wrap items-center gap-x-3 px-4 py-1 text-sm">
                      <p className="min-w-0 flex-1 basis-56 py-2 text-text-secondary">
                        {!view.servers.ok
                          ? view.servers.error
                          : view.servers.list.length
                            ? `${C.servers.connected}.`
                            : C.servers.none}
                      </p>
                      {!view.servers.ok && (
                        <button
                          type="button"
                          className="ui-btn-secondary min-h-11"
                          onClick={() => setAdding("key")}
                        >
                          {C.servers.newKey}
                        </button>
                      )}
                      <DisconnectHetzner onChange={refetch} />
                    </div>
                  </div>
                )}
              </section>

              <section className="ui-mgroup">
                <h2 className="ui-mgroup-title">
                  GPUs <span>{gpus.length ? gpus.length : "none yet"}</span> <WhereFrom of="gpus" />
                </h2>
                {gpus.length ? (
                  <p className="text-sm text-text-secondary">{[...new Set(gpus)].join(", ")}</p>
                ) : (
                  <div className="ui-mrow p-4">
                    <p className="font-medium text-text-primary">Could add a GPU</p>
                    <p className="text-sm text-text-secondary">
                      For running open models yourself. Price not checked.
                    </p>
                    <button
                      type="button"
                      className="ui-btn-secondary mt-3 min-h-11 self-start"
                      onClick={() => setRent(true)}
                    >
                      See GPUs
                    </button>
                  </div>
                )}
              </section>

              {(robots?.robots?.length ?? 0) > 0 && (
                <section className="ui-mgroup">
                  <h2 className="text-sm font-medium text-text-secondary">
                    Robots{" "}
                    <span className="font-normal text-text-tertiary">{robots!.robots!.length}</span>
                  </h2>
                  {robots!.robots!.map((robot) => (
                    <ListRow
                      key={robot.id}
                      href={`/robots/${robot.id}`}
                      title={robot.name}
                      secondary={
                        robot.robotClass ? String(robot.robotClass) : "Robot · status only"
                      }
                      trailing="Status only"
                      chevron
                    />
                  ))}
                </section>
              )}
            </div>

            <div className="ui-compute-side">
              {openMachine ? (
                <ComputeOpen
                  machine={openMachine}
                  jobs={(cron?.jobs ?? []).map((j) => ({
                    id: j.id,
                    name: j.name,
                    enabled: j.enabled,
                    schedule: { expr: j.schedule?.expr ?? "" },
                  }))}
                  onClose={() => setOpenId(null)}
                  onChange={refetch}
                />
              ) : (
                <>
                  <GithubChecks data={view} ci={ci} />
                  {view.now.waiting.length > 0 && (
                    <Section
                      title="Waiting"
                      right={<WhereFrom of="going-on" readAt={view.readAt} />}
                    >
                      <List aria-label="Waiting">
                        {view.now.waiting.map((w) => (
                          <ListRow
                            key={w.href + w.name}
                            href={w.href}
                            title={w.count > 1 ? `${w.name} · ${w.count}` : w.name}
                            secondary={w.why}
                            chevron
                          />
                        ))}
                      </List>
                    </Section>
                  )}
                  {view.now.outsideLine && (
                    <p className="text-sm text-text-secondary">{view.now.outsideLine}</p>
                  )}
                  <Section title="What your projects run on">
                    <List aria-label="What your projects run on">
                      <ListRow
                        href="/packages"
                        icon={Boxes}
                        title="Packages"
                        secondary="Shared packages, and which are behind"
                        chevron
                      />
                    </List>
                  </Section>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {addDialog}
      {rent && <RentPower onClose={() => setRent(false)} />}
    </PageLayout>
  );
}

function Answers({ data }: { data: MachinesResponse }) {
  return (
    <Section title="Right now" right={<WhereFrom of="capacity" readAt={data.readAt} />}>
      <dl className="ui-capacity">
        <div>
          <dt>Running</dt>
          <dd>{data.now.runningLine}</dd>
        </div>
        <div>
          <dt>Works</dt>
          <dd>{data.now.worksLine}</dd>
        </div>
        <div>
          <dt>Out of limit</dt>
          <dd>{data.now.outLine}</dd>
        </div>
        {data.now.offLine && (
          <div>
            <dt>Turned off</dt>
            <dd>{data.now.offLine}</dd>
          </div>
        )}
        <div>
          <dt>Next job</dt>
          <dd data-placement={data.placement[0]?.kind ?? "coding-session"}>
            {data.now.nextLine} <WhereFrom of="placement" readAt={data.readAt} />
          </dd>
        </div>
      </dl>
    </Section>
  );
}

function GithubChecks({
  data,
  ci,
}: {
  data: MachinesResponse;
  ci: ReturnType<typeof ciForCompute<MachinesResponse["ciJobs"][number]>>;
}) {
  const idle = ci.running.length === 0;
  const body = (
    <>
      {data.ciError && <p className="text-sm text-text-secondary">{plainCiError(data.ciError)}</p>}
      {ci.running.length > 0 && (
        <List aria-label="Running on GitHub">
          {ci.running.map((job) => (
            <CiRow key={job.id} job={job} />
          ))}
        </List>
      )}
      {ci.latest.length > 0 && (
        <List aria-label="Last check per repository">
          {ci.latest.map((job) => (
            <CiRow key={`last-${job.id}`} job={job} />
          ))}
        </List>
      )}
      {!data.ciError && ci.running.length === 0 && ci.latest.length === 0 && (
        <p className="text-sm text-text-tertiary">No checks have run on GitHub lately.</p>
      )}
    </>
  );
  if (idle) {
    return (
      <details className="ui-compute-limits">
        <summary>
          Running on GitHub
          {ci.latest.length ? ` · last results` : ""} <WhereFrom of="ci" readAt={data.readAt} />
        </summary>
        <div className="mt-3 flex flex-col gap-3">{body}</div>
      </details>
    );
  }
  return (
    <Section title="Running on GitHub" right={<WhereFrom of="ci" readAt={data.readAt} />}>
      {body}
    </Section>
  );
}

function CiRow({ job }: { job: MachinesResponse["ciJobs"][number] }) {
  const words = !job.conclusion
    ? "Running"
    : job.conclusion === "success"
      ? "Passed"
      : job.conclusion === "failure"
        ? "Failed"
        : "Ended";
  const when = job.startedAt ? elapsedLabel(job.startedAt) : null;
  return (
    <ListRow
      href={`https://github.com/${job.repo}/actions/runs/${job.id}`}
      external
      title={`${job.repo.split("/")[1] ?? job.repo} · ${job.name}`}
      secondary={[words, when, job.pr ? `PR #${job.pr}` : null, job.runner]
        .filter(Boolean)
        .join(" · ")}
    />
  );
}

function RentPower({ onClose }: { onClose: () => void }) {
  return (
    <div className="ui-card-shell mt-4 flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-medium text-text-primary">Rent or buy more power</h2>
          <p className="text-sm text-text-secondary">
            A suggestion with its price. You rent it yourself. Loki never pays.
          </p>
        </div>
        <button type="button" className="ui-btn-ghost min-h-11 px-3" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="text-sm text-text-secondary">
        Cleaning up and moving work come first. Prices from Hetzner and Lambda were not read for
        this page, so each row says Price not checked.
      </p>
      <a
        className="ui-btn-secondary min-h-11 self-start"
        href="https://www.hetzner.com/cloud"
        target="_blank"
        rel="noreferrer"
      >
        Open Hetzner
      </a>
      <a
        className="ui-btn-secondary min-h-11 self-start"
        href="https://lambda.ai"
        target="_blank"
        rel="noreferrer"
      >
        Open Lambda
      </a>
    </div>
  );
}

function withNow(data: MachinesResponse): MachinesResponse {
  return {
    ...data,
    now: computePageNow({
      machines: [data.computer, data.loki]
        .filter((m): m is NonNullable<typeof m> => Boolean(m))
        .map((m) => ({
          id: m.id,
          name: m.name,
          online: m.online,
          sessions: m.sessionRows,
        })),
      ciJobs: data.ciJobs ?? [],
      ciRead: !data.ciError,
      capacity: data.capacity,
    }),
  };
}

function previewOf(value: string | null): Preview {
  if (value === "loading" || value === "empty" || value === "error" || value === "offline") {
    return value;
  }
  return null;
}

function forceOffline(data: MachinesResponse): MachinesResponse {
  if (!data.computer) return data;
  return {
    ...data,
    computer: { ...data.computer, online: false, takesWork: false, sessionRows: [] },
  };
}

function plainCiError(error: string): string {
  if (/not connected/i.test(error)) return "GitHub is not connected, so checks cannot be read.";
  if (/could not be read/i.test(error)) return "GitHub could not be read just now.";
  return "Checks on GitHub could not be read just now.";
}
