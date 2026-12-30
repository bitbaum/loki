"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Boxes } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { PageActionButton } from "@/components/ui/page-action";
import { EmptyState } from "@/components/ui/empty-state";
import { Fold } from "@/components/ui/fold";
import { Section } from "@/components/ui/section-heading";
import { List, ListRow } from "@/components/ui/list-row";
import { WhereFrom } from "@/components/ui/where-from";
import { usePoll } from "@/hooks/use-poll";
import { useFetch } from "@/hooks/use-fetch";
import { useStatus } from "@/hooks/use-status";
import { isCurrentMachine, useCurrentMachine } from "@/hooks/use-current-machine";
import type { MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { rentedOnly } from "@/lib/machines/own-servers";
import { runnerProductName } from "@/lib/remote-capability";
import { ciForCompute, computePageNow } from "@/lib/compute/page-now";
import type { Status } from "@/lib/status/model";
import { workNow } from "@/lib/status/work-now";
import { DisconnectHetzner } from "@/components/machines/HetznerAccount";
import { AddMachineDrawer } from "./AddMachineDrawer";
import {
  ConnectThisComputer,
  useHideDesktopDownload,
} from "@/components/desktop/ConnectThisComputer";
import { IsThatEverything } from "./IsThatEverything";
import { MachineTile } from "@/components/compute/machine/MachineTile";
import { NameNewMachine } from "@/components/compute/machine/NameMachine";
import { ServerTile } from "@/components/compute/machine/ServerTile";
import { machineHref } from "@/lib/machines/machine-href";
import { SharedWithMe } from "./SharedWithMe";
import { GpuMachineCard, GpuOpen, type GpuCardModel } from "./GpuMachineCard";
import { PerksSection } from "@/components/redesign/marketplace/PerksSection";
import { loadPriceList } from "@/lib/compute/price-list";
import type { Perk } from "@/lib/compute/perks";
import { elapsedLabel } from "@/lib/dispatch-status";
import type { RobotWithAttributes } from "@/db/queries/robots";

type Preview = "loading" | "empty" | "error" | "offline" | null;

export function ComputePage() {
  const params = useSearchParams();
  const preview = previewOf(params.get("state"));
  const { data, loading, error, refetch } = usePoll<MachinesResponse>(
    preview === "loading" || preview === "error" ? null : "/api/machines",
    15_000,
  );
  const { data: robots } = useFetch<{ robots?: RobotWithAttributes[] }>("/api/robots?limit=20");
  const { data: perkData, refetch: refetchPerks } = useFetch<{
    perks?: Perk[];
    emailOptIn?: boolean;
    advice?: string | null;
  }>(preview === "loading" || preview === "error" ? null : "/api/compute/perks");
  const [adding, setAdding] = useState<"any" | "key" | "code" | "server" | null>(
    // A machine that shows a code sends its person here.
    params.get("add") === "code" ? "code" : null,
  );
  const [openGpu, setOpenGpu] = useState<string | null>(null);

  const { status } = useStatus();
  const currentMachine = useCurrentMachine();
  const insideDesktop = useHideDesktopDownload();
  const offline = preview === "offline";
  const raw = offline && data ? forceOffline(data) : data;
  const view = raw ? withNow(raw, offline && status ? statusOffline(status) : status) : null;
  const others = view?.others ?? [];
  const own = [view?.computer, ...others].flatMap((m) => (m ? [m] : []));
  const ownServers = own.filter((m) => m.server);
  // Always surface the exact computer you are sitting at first, then online peers, then offline.
  const computers = own
    .filter((m) => !m.server)
    .sort((a, b) => {
      const aHere = isCurrentMachine(currentMachine, a) ? 1 : 0;
      const bHere = isCurrentMachine(currentMachine, b) ? 1 : 0;
      if (aHere !== bHere) return bHere - aHere;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return 0;
    });

  const gpu = view && openGpu ? gpuCardsFor(view).find((card) => card.id === openGpu) : undefined;

  // "Offer your machine" on More power leads here, and so does the notice that
  // someone's work ran (?guests= names the computer): sharing is on its page.
  const router = useRouter();
  const guestsAt = params.get("guests");
  const shared = guestsAt
    ? [view?.computer, ...others].find((m) => m?.computer === guestsAt)
    : params.get("share")
      ? view?.computer
      : null;
  const shareKey = shared?.about.key;
  useEffect(() => {
    if (shareKey) router.replace(`${machineHref(shareKey)}#sharing`);
  }, [shareKey, router]);

  const addDialog = adding && (
    <AddMachineDrawer
      servers={view?.servers}
      machines={[view?.computer, ...others].flatMap((m) => (m ? [m] : []))}
      keyFirst={adding === "key"}
      codeFirst={adding === "code"}
      serverFirst={adding === "server"}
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

  const rented = rentedOnly(view);
  const serversListed = (view.loki ? 1 : 0) + ownServers.length + rented.length;
  const gpuCards = gpuCardsFor(view);
  const rentedGpus = (view.typedServers ?? []).filter((s) => s.graphics);
  const hasGpus = gpuCards.length + rentedGpus.length > 0;
  const empty =
    preview === "empty" ||
    (!view.computer && !view.loki && view.known.length === 0 && rented.length === 0);
  const added = [...computers, ...ownServers].filter((m) => m.about.isNew && m.online);
  const outdated = [...computers, ...ownServers].filter(
    (m) => m.about.desktop?.behind || m.about.osUpdate?.ready,
  );
  const ci = ciForCompute(view.ciJobs ?? []);
  return (
    <PageLayout
      title={C.title}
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
                  {C.add.button}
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
          {added.map((m) => (
            <NameNewMachine key={m.about.key} machine={m} onSaved={refetch} />
          ))}
          {outdated.length > 0 && (
            <div className="ui-mrow gap-2 p-4" role="status">
              <p className="font-medium text-text-primary">
                {outdated.length === 1
                  ? `Update available for ${outdated[0]!.name}`
                  : `Updates available on ${outdated.length} machines`}
              </p>
              <div className="flex flex-wrap gap-2">
                {outdated.map((m) => {
                  const parts = [
                    m.about.desktop?.behind
                      ? runnerProductName(m.about.osName, m.screen) === "Loki agent"
                        ? `Loki agent ${m.about.desktop.version} · update with tlonix update`
                        : `Loki Desktop ${m.about.desktop.version} → ${m.about.desktop.latest}`
                      : null,
                    m.about.osUpdate?.ready ? `${m.about.osName ?? "Tlonix"} update ready` : null,
                  ].filter(Boolean);
                  return (
                    <Link
                      key={m.about.key}
                      href={machineHref(m.about.key)}
                      className="ui-btn-secondary min-h-11 px-3 text-sm"
                    >
                      {m.name}: {parts.join(" · ")}
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
          <div className="ui-compute">
            <div className="ui-compute-main">
              {computers.length > 0 && (
                <section className="ui-mgroup" aria-labelledby="compute-computers">
                  <h2 id="compute-computers" className="ui-mgroup-title">
                    Computers <span>{computers.length}</span>{" "}
                    <WhereFrom of="computers" readAt={view.computer?.lastSeen ?? null} />
                  </h2>
                  <div className="ui-mtiles">
                    {computers.map((m) => (
                      <MachineTile key={m.about.key} machine={m} />
                    ))}
                  </div>
                  <p className="text-sm text-text-secondary">
                    <Link href="/compute/share" className="underline underline-offset-2">
                      Share this screen
                    </Link>
                    {" · "}
                    watch it from another device. The tab must stay open.
                    {insideDesktop ? "" : " Full control needs Loki Desktop."}
                  </p>
                  {insideDesktop && <ConnectThisComputer />}
                </section>
              )}
              {computers.length === 0 && view.role !== "client" && (
                <section className="ui-mgroup">
                  <h2 className="ui-mgroup-title">
                    Computers <WhereFrom of="computers" />
                  </h2>
                  <div className="ui-mrow ui-mrow-empty">
                    <p className="ui-mrow-name">{C.computer.title}</p>
                    <p className="ui-mrow-kind">{C.computer.why}</p>
                    {insideDesktop ? (
                      <ConnectThisComputer />
                    ) : (
                      <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
                        {C.computer.action}
                      </Link>
                    )}
                  </div>
                </section>
              )}

              <section className="ui-mgroup" aria-labelledby="compute-servers">
                <h2 id="compute-servers" className="ui-mgroup-title">
                  Servers <span>{serversListed}</span>{" "}
                  <WhereFrom of="servers" readAt={view.readAt} />
                </h2>
                <div className="ui-mtiles">
                  {view.loki && <MachineTile machine={view.loki} />}
                  {ownServers.map((m) => (
                    <MachineTile key={m.about.key} machine={m} />
                  ))}
                  {rented.map((s) => (
                    <ServerTile key={s.key} server={s} />
                  ))}
                </div>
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

              {hasGpus ? (
                <GpuSection view={view} onOpen={setOpenGpu} />
              ) : (
                <Fold title="GPUs" note="none yet">
                  <GpuSection view={view} onOpen={setOpenGpu} />
                </Fold>
              )}

              <SharedWithMe openShare={params.get("shared")} />

              <Fold title="More on Compute" note="Setup check, perks & extra power">
                <div className="flex flex-col gap-6">
                  <IsThatEverything
                    view={view}
                    onAdd={(what) => setAdding(what === "server" ? "server" : "any")}
                  />

                  <p className="ui-mnext">
                    <span className="min-w-0 flex-1">
                      <strong>Need more power?</strong> Rent a server or GPU, ask for Loki Cloud
                      room, or offer a machine you already have.
                    </span>
                    <Link
                      href="/compute/more"
                      className="ui-btn-secondary min-h-11 shrink-0 px-3 text-sm"
                    >
                      Get more power
                    </Link>
                  </p>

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
                        <span className="font-normal text-text-tertiary">
                          {robots!.robots!.length}
                        </span>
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
              </Fold>
            </div>

            <div className="ui-compute-side">
              <Answers data={view} />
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
      {addDialog}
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
          <dt>Can work</dt>
          <dd>{data.now.worksLine}</dd>
        </div>
        <div>
          <dt>Used up</dt>
          <dd>{data.now.outLine}</dd>
        </div>
        {data.now.offLine && (
          <div>
            <dt>Turned off</dt>
            <dd>{data.now.offLine}</dd>
          </div>
        )}
        <div>
          <dt>Next work goes to</dt>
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
  const rented = (view.typedServers ?? []).filter((s) => s.graphics);
  const prices = loadPriceList();
  const cheapest = prices.lambda_1x
    .slice()
    .sort((a, b) => a.usd_per_gpu_hour - b.usd_per_gpu_hour)[0];
  return (
    <section className="ui-mgroup">
      <h2 className="ui-mgroup-title">
        GPUs <span>{cards.length + rented.length || "none yet"}</span> <WhereFrom of="gpus" />
      </h2>
      {rented.map((s) => (
        <ListRow
          key={s.key}
          href={machineHref(s.key)}
          title={s.graphics}
          secondary={[`In ${s.name}`, s.price].filter(Boolean).join(" · ")}
          chevron
        />
      ))}
      {cards.length ? (
        cards.map((card) => (
          <GpuMachineCard key={card.id} card={card} onOpen={() => onOpen(card.id)} />
        ))
      ) : rented.length ? null : (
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
                At Lambda, plus tax{prices.staleLabel ? ` · ${prices.staleLabel}` : ""}
              </span>
            </p>
          )}
          <Link href="/compute/more?tab=rent" className="ui-btn-secondary mt-3 min-h-11 self-start">
            See GPUs to rent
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
