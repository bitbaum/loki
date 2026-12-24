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
import { useStatus } from "@/hooks/use-status";
import type { MachineCard, MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { serverCount } from "@/lib/compute/server-count";
import { ciForCompute, computePageNow } from "@/lib/compute/page-now";
import type { Status } from "@/lib/status/model";
import { workNow } from "@/lib/status/work-now";
import { DisconnectHetzner } from "@/components/machines/HetznerAccount";
import { AddMachineDrawer } from "./AddMachineDrawer";
import { ComputeMachineCard, ComputeWatchServer } from "./ComputeMachineCard";
import { ComputeOpen } from "./ComputeOpen";
import { SharedWithMe } from "./SharedWithMe";
import { GpuMachineCard, GpuOpen, type GpuCardModel } from "./GpuMachineCard";
import { PerksSection } from "@/components/redesign/marketplace/PerksSection";
import { loadPriceList } from "@/lib/compute/price-list";
import type { Perk } from "@/lib/compute/perks";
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
  const { data: perkData, refetch: refetchPerks } = useFetch<{
    perks?: Perk[];
    emailOptIn?: boolean;
    advice?: string | null;
  }>(preview === "loading" || preview === "error" ? null : "/api/compute/perks");
  const [adding, setAdding] = useState<"any" | "key" | null>(null);
  // ?guests= names one of the person's computers, from a notification.
  const guestsAt = params.get("guests");
  const [openId, setOpenId] = useState<string | null>(
    guestsAt ? `guests:${guestsAt}` : params.get("share") ? "local" : null,
  );
  const [openAt, setOpenAt] = useState<"tools" | "health" | "share">(
    guestsAt || params.get("share") ? "share" : "tools",
  );
  const [openGpu, setOpenGpu] = useState<string | null>(null);

  const { status } = useStatus();
  const offline = preview === "offline";
  const raw = offline && data ? forceOffline(data) : data;
  const view = raw ? withNow(raw, offline && status ? statusOffline(status) : status) : null;
  const others = view?.others ?? [];
  const openMachine =
    openId === "cloud"
      ? view?.loki
      : openId === "local"
        ? view?.computer
        : ([view?.computer, ...others].find(
            (m) => m && (cardKey(m) === openId || `guests:${m.computer}` === openId),
          ) ?? null);
  const ownServers = others.filter((m) => m.server);
  const ownComputers = others.filter((m) => !m.server);

  const gpu = view && openGpu ? gpuCardsFor(view).find((card) => card.id === openGpu) : undefined;

  const open = (id: string) => {
    setOpenAt("tools");
    setOpenId(id);
  };

  const addDialog = adding && (
    <AddMachineDrawer
      servers={view?.servers}
      keyFirst={adding === "key"}
      onServersChange={refetch}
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

  const serversListed = serverCount(view) + ownServers.length;
  const empty = preview === "empty" || (!view.computer && !view.loki && view.known.length === 0);
  const offlineComputer = view.computer && !view.computer.online ? view.computer : null;
  const ci = ciForCompute(view.ciJobs ?? []);
  return (
    <PageLayout
      title={C.title}
      // What runs is the first line of "Right now", not said twice.
      action={<PageActionButton label={C.add.button} onClick={() => setAdding("any")} />}
    >
      {empty ? (
        <>
          <EmptyState
            title="No machines of your own yet"
            action={
              <span className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  className="ui-btn-primary min-h-11"
                  onClick={() => setAdding("any")}
                >
                  Add a machine
                </button>
                <Link href="/compute/more" className="ui-btn-secondary min-h-11">
                  Get more power
                </Link>
              </span>
            }
          >
            Add your own computer to work with your files and your own AI tool subscriptions.
          </EmptyState>
          <SharedWithMe openShare={params.get("shared")} />
        </>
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
                onClick={() => {
                  const step = view.nextStep;
                  setOpenAt("health");
                  setOpenId(step?.computer ?? step?.machineId ?? null);
                }}
              >
                Review
              </button>
            </p>
          )}

          <div className="ui-compute">
            <div className="ui-compute-main">
              {(view.computer || ownComputers.length > 0) && (
                <section className="ui-mgroup" aria-labelledby="compute-computers">
                  <h2 id="compute-computers" className="ui-mgroup-title">
                    Computers <span>{(view.computer ? 1 : 0) + ownComputers.length}</span>{" "}
                    <WhereFrom of="computers" readAt={view.computer?.lastSeen ?? null} />
                  </h2>
                  {view.computer && (
                    <ComputeMachineCard machine={view.computer} onOpen={() => open("local")} />
                  )}
                  {ownComputers.map((m) => (
                    <ComputeMachineCard
                      key={cardKey(m)}
                      machine={m}
                      onOpen={() => open(cardKey(m))}
                    />
                  ))}
                </section>
              )}
              {!view.computer && ownComputers.length === 0 && view.role !== "client" && (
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
                    onOpen={() => open("cloud")}
                  />
                )}
                {ownServers.map((m) => (
                  <ComputeMachineCard
                    key={cardKey(m)}
                    machine={m}
                    onOpen={() => open(cardKey(m))}
                  />
                ))}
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

              <SharedWithMe openShare={params.get("shared")} />

              <p className="ui-mnext">
                <span className="min-w-0 flex-1">
                  <strong>Need more power?</strong> Rent a server or GPU, ask for Loki Cloud room,
                  or offer a machine you already have.
                </span>
                <Link
                  href="/compute/more"
                  className="ui-btn-secondary min-h-11 shrink-0 px-3 text-sm"
                >
                  Get more power
                </Link>
              </p>

              <GpuSection view={view} onOpen={setOpenGpu} />

              <PerksSection
                perks={perkData?.perks ?? []}
                emailOptIn={perkData?.emailOptIn ?? false}
                advice={perkData?.advice ?? null}
                onChange={refetchPerks}
              />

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
              <GithubChecks data={view} ci={ci} />
              {view.now.waiting.length > 0 && (
                <Section title="Waiting" right={<WhereFrom of="going-on" readAt={view.readAt} />}>
                  <List aria-label="Waiting">
                    {view.now.waiting.map((w) => (
                      <ListRow
                        key={`${w.name}|${w.why}`}
                        href={w.href ?? undefined}
                        title={w.count > 1 ? `${w.name} · ${w.count}` : w.name}
                        secondary={w.why}
                        chevron={w.href !== null}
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
            </div>
          </div>
        </>
      )}

      {gpu && <GpuOpen card={gpu} onClose={() => setOpenGpu(null)} />}
      {openMachine && (
        <ComputeOpen
          key={openId}
          machine={openMachine}
          startAt={openAt}
          jobs={(cron?.jobs ?? []).map((j) => ({
            id: j.id,
            name: j.name,
            enabled: j.enabled,
            schedule: { expr: j.schedule?.expr ?? "" },
          }))}
          onClose={() => setOpenId(null)}
          products={
            openMachine.id === "cloud"
              ? { swap: view.productSwap ?? [], limits: view.productLimits }
              : undefined
          }
          onChange={refetch}
        />
      )}
      {addDialog}
    </PageLayout>
  );
}

/** Which card was opened: another computer by its own id. */
const cardKey = (m: MachineCard) => m.computer ?? m.name;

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
      secondary={[
        job.failed?.length ? `Failed: ${job.failed.join(", ")}` : words,
        when,
        job.pr ? `PR #${job.pr}${job.baseWarning ? ` ${job.baseWarning}` : ""}` : null,
        job.runner,
      ]
        .filter(Boolean)
        .join(" · ")}
    />
  );
}

function gpuCardsFor(view: MachinesResponse): GpuCardModel[] {
  const cards: GpuCardModel[] = [];
  const pushMachine = (machine: NonNullable<MachinesResponse["computer"]>) => {
    const reported =
      machine.gpuCards ??
      (machine.gpus ?? []).map((name) => ({ name, memoryMb: null, memoryUsedMb: null }));
    for (const gpu of reported) {
      const session = machine.sessionRows[0] ?? null;
      cards.push({
        id: `${machine.computer ?? machine.id}:${gpu.name}`,
        name: machine.name,
        model: gpu.name,
        provider: null,
        online: machine.online,
        memoryMb: gpu.memoryMb,
        memoryUsedMb: gpu.memoryUsedMb,
        sessionName: session?.name ?? null,
        sessionHref: session
          ? `/terminal?source=${machine.id === "cloud" ? "cloud" : "machine"}&tab=${encodeURIComponent(session.tab)}`
          : null,
        priceUsdPerHour: null,
        priceNote: null,
        paidBy: "This GPU is on a machine you already have",
        lastSeen: machine.lastSeen,
      });
    }
  };
  if (view.computer) pushMachine(view.computer);
  if (view.loki) pushMachine(view.loki);
  for (const other of view.others ?? []) pushMachine(other);
  return cards;
}

function GpuSection({ view, onOpen }: { view: MachinesResponse; onOpen: (id: string) => void }) {
  const cards = gpuCardsFor(view);
  const prices = loadPriceList();
  const cheapest = prices.lambda_1x
    .slice()
    .sort((a, b) => a.usd_per_gpu_hour - b.usd_per_gpu_hour)[0];
  return (
    <section className="ui-mgroup">
      <h2 className="ui-mgroup-title">
        GPUs <span>{cards.length ? cards.length : "none yet"}</span> <WhereFrom of="gpus" />
      </h2>
      {cards.length ? (
        cards.map((card) => (
          <GpuMachineCard key={card.id} card={card} onOpen={() => onOpen(card.id)} />
        ))
      ) : (
        <div className="ui-mrow p-4">
          <p className="font-medium text-text-primary">Could add a GPU</p>
          <p className="text-sm text-text-secondary">
            For running open models yourself, making images or video, and training or fine-tuning a
            model.
          </p>
          {cheapest && (
            <p className="mt-2 text-sm text-text-secondary">
              {cheapest.name.replace(/^NVIDIA\s+/, "")}: from{" "}
              {`$${cheapest.usd_per_gpu_hour.toFixed(2)}`} per GPU hour
              <span className="block text-text-tertiary">
                Lambda, read {prices.read_at}
                {prices.staleLabel ? ` · ${prices.staleLabel}` : ""}, plus tax
              </span>
            </p>
          )}
          <Link href="/compute/more?tab=rent" className="ui-btn-secondary mt-3 min-h-11 self-start">
            Get more power
          </Link>
        </div>
      )}
    </section>
  );
}

/**
 * What runs now, from the same shared reading as every other page
 * (useStatus): this page's own answer is a few seconds older or newer, and
 * two readings are how two pages disagreed.
 */
function withNow(data: MachinesResponse, status: Status | null): MachinesResponse {
  if (!status) return data;
  return {
    ...data,
    now: computePageNow({
      work: workNow(status),
      places: [data.computer, data.loki, ...(data.others ?? [])].flatMap((m) => (m ? [m] : [])),
      ciJobs: data.ciJobs ?? [],
      ciRead: !data.ciError,
      capacity: data.capacity,
    }),
  };
}

/** The same, with the person's computer switched off (`?state=offline`). */
function statusOffline(status: Status): Status {
  return {
    ...status,
    openRuns: [],
    machines: status.machines.map((m) =>
      m.channel === "local" ? { ...m, on: false, takesWork: false, sessions: [] } : m,
    ),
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
