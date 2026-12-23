"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Boxes, Cloud, Laptop, Wrench } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { PageLayout } from "@/components/ui/page-layout";
import { PageActionButton } from "@/components/ui/page-action";
import { WhereFrom } from "@/components/ui/where-from";
import { Section } from "@/components/ui/section-heading";
import { useFetch } from "@/hooks/use-fetch";
import { usePoll } from "@/hooks/use-poll";
import type { MachinesResponse } from "@/app/api/machines/route";
import type { AwarenessPicture } from "@/lib/awareness/picture";
import { busyLine } from "@/lib/machine-info";
import { MACHINES_COPY as C } from "@/config/machines";
import { liveCiCount } from "@/lib/ci-jobs";
import { CiJobs, LiveProducts, NowOnCompute } from "./ComputeNow";
import { serverCount } from "@/lib/compute/server-count";
import { CapacityNow } from "./CapacityNow";
import { MachineRow } from "./MachineRow";
import { ServersSection } from "./ServersSection";

/**
 * Machines (redesign PRD 7.1): the computers a person's work runs on, the
 * same page for every account, each account seeing only its own.
 *
 * The first line says what is being built now. Under it, one quiet line for
 * the most useful next step, when a machine needs care. Then the machines in
 * fixed groups, Computers and Servers, each a row with its disk and memory as
 * measured, its AI tools in a line, and its sessions; the detail opens in
 * place. A group with nothing in it is not drawn, except a computer of one's
 * own, which says how to add one. What else uses the machines (waiting work,
 * checks on GitHub, live products) stands beside them on a wide screen and
 * under them on a phone.
 */
const AddMachineDialog = dynamic(
  () => import("./AddMachineDialog").then((m) => m.AddMachineDialog),
  { ssr: false },
);

/** "A build" → "a build"; "AI" inside a name stays as it is. */
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

type Placed = MachinesResponse["placement"][number];
/**
 * Kinds of job that got the same answer are one line. Five kinds each
 * repeating one sentence about one machine read as five findings and were one
 * (G, 15 Dec 2026).
 */
function groupPlacement(advice: Placed[]) {
  // The rule's own sentence lists the programs each kind needs ("has git,
  // node"), which differs by kind and is not what a person decides on: group
  // by the machine chosen and by why the others were passed over.
  const keyOf = (p: Placed) =>
    [p.machineId, ...p.passedOver.map((d) => d.machineId + d.reason), ...p.notes].join("|");
  const groups = new Map<
    string,
    { machineName: string | null; sentence: string; kinds: Placed["kind"][] }
  >();
  for (const p of advice) {
    const g = groups.get(keyOf(p));
    if (g) g.kinds.push(p.kind);
    else
      groups.set(keyOf(p), {
        machineName: p.machineName,
        sentence: plainReason(p),
        kinds: [p.kind],
      });
  }
  return [...groups.values()];
}
/** Why here and not there, without the list of programs each kind needs. */
function plainReason(p: Placed): string {
  const not = p.passedOver.map((d) => `Not ${d.machineName}: ${d.reason}.`).join(" ");
  const noted = p.notes.length ? ` Worth knowing: ${p.notes.join("; ")}.` : "";
  return p.machineId
    ? `${C.placement.fits}${noted}${not ? ` ${not}` : ""}`
    : `${C.placement.none}${not ? ` ${not}` : ""}`;
}

const KNOWN_WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const shortWhen = (iso: string) => KNOWN_WHEN.format(new Date(iso));

export function MachinesView() {
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);
  const { data: awareness } = useFetch<{ picture?: AwarenessPicture }>("/api/awareness");
  const [adding, setAdding] = useState(false);

  return (
    <PageLayout
      title={C.title}
      subtitle={data?.building ?? C.intro}
      // The page's one action, in the shared shape: a round "+" in the top bar
      // on a phone, a pill with its words from md up. As a full button it left
      // the phone's title three letters ("Machi…", seen 11 Dec in the app).
      action={<PageActionButton label={C.add.button} onClick={() => setAdding(true)} />}
    >
      {loading && !data ? (
        <p className="ui-dlist-note" role="status">
          Looking at your machines…
        </p>
      ) : !data ? (
        <div className="ui-dlist-note" role="alert">
          <span>Your machines could not be read just now.</span>
          <button type="button" className="ui-btn-secondary min-h-11" onClick={refetch}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {data.nextStep && (
            <p className="ui-mnext" role="status">
              <Wrench className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <strong>{data.nextStep.machine}:</strong> {data.nextStep.text}
              </span>
              {/* A warning that names sessions offers the way to them. */}
              {data.nextStep.action === "see-sessions" && (
                <Link
                  href={`/terminal?source=${data.nextStep.machineId === "cloud" ? "cloud" : "machine"}`}
                  className="ui-btn-secondary min-h-11 shrink-0 px-3 text-sm"
                >
                  {C.seeSessions}
                </Link>
              )}
            </p>
          )}
          {data.capacity && <CapacityNow capacity={data.capacity} readAt={data.readAt} />}
          <div className="ui-compute">
            <div className="ui-compute-main">
              <Computers data={data} onChange={refetch} />
              <section className="ui-mgroup" aria-labelledby="machines-servers">
                <h2 id="machines-servers" className="ui-mgroup-title">
                  {C.groups.servers} <span>{serverCount(data)}</span>{" "}
                  <WhereFrom of="servers" readAt={data.readAt} />
                </h2>
                {data.loki ? (
                  <MachineRow m={data.loki} icon={Cloud} onChange={refetch} />
                ) : (
                  <div className="ui-mrow ui-mrow-empty">
                    <p className="ui-mrow-name">{C.loki.title}</p>
                    <p className="ui-mrow-kind">{C.loki.client}</p>
                  </div>
                )}
                <div id="servers">
                  <ServersSection servers={data.servers} role={data.role} onChange={refetch} />
                </div>
              </section>
              <GpuLine data={data} />
              {(data.placement?.length ?? 0) > 0 && <Placement data={data} />}
            </div>

            <div className="ui-compute-side">
              {awareness?.picture && (
                <NowOnCompute
                  picture={awareness.picture}
                  whereNext={data.capacity?.next ?? null}
                  restartWaiting={data.restartWaiting}
                  checks={{ live: liveCiCount(data.ciJobs ?? []), read: !data.ciError }}
                  machineName={(channel) =>
                    channel === "cloud"
                      ? (data.loki?.name ?? C.loki.title)
                      : (data.computer?.name ?? C.computer.title)
                  }
                />
              )}
              <CiJobs jobs={data.ciJobs ?? []} error={data.ciError ?? null} readAt={data.readAt} />
              <LiveProducts
                swap={data.productSwap ?? []}
                limits={data.productLimits ?? []}
                readAt={data.loki?.lastSeen ?? null}
              />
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

      {adding && <AddMachineDialog onClose={() => setAdding(false)} />}
    </PageLayout>
  );
}

/**
 * Every computer of this account, each its own row (R109: two laptops were one
 * row, whichever spoke last). The one heard from most recently has its full
 * reading; the others show what they last said about themselves.
 */
function Computers({ data, onChange }: { data: MachinesResponse; onChange: () => void }) {
  const others = data.known.filter((m) => !data.computer || m.name !== data.computer.name);
  return (
    <section className="ui-mgroup" aria-labelledby="machines-computers">
      <h2 id="machines-computers" className="ui-mgroup-title">
        {C.groups.computers} <span>{(data.computer ? 1 : 0) + others.length}</span>{" "}
        <WhereFrom of="computers" readAt={data.computer?.lastSeen ?? null} />
      </h2>
      {data.computer ? (
        <MachineRow m={data.computer} icon={Laptop} onChange={onChange} />
      ) : (
        <div className="ui-mrow ui-mrow-empty">
          <p className="ui-mrow-name">
            {C.computer.title} <span className="ui-machine-optional">{C.computer.optional}</span>
          </p>
          <p className="ui-mrow-kind">{C.computer.why}</p>
          <BrowserFacts />
          <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
            {C.computer.action}
          </Link>
        </div>
      )}
      {others.map((m) => (
        <div key={m.id} className="ui-mrow" data-known-machine={m.id}>
          <div className="ui-mrow-head">
            <span className="ui-mrow-icon" aria-hidden="true">
              <Laptop className="h-5 w-5" />
            </span>
            <span className="ui-mrow-id">
              <span className="ui-mrow-name">{m.name ?? C.known.unnamed}</span>
              <span className="ui-mrow-kind">
                {m.legacy ? C.known.legacy : C.known.size(m.cpus, m.memTotalMb)}
              </span>
            </span>
            <span className="ui-known-state">
              <span
                className={`ui-dot ${m.online ? "ui-dot-positive" : "ui-dot-neutral"}`}
                aria-hidden="true"
              />
              {m.online ? C.known.on : C.known.off(shortWhen(m.lastSeenAt))}
            </span>
          </div>
          {m.online && (m.cpus || m.memAvailableMb !== null) && (
            <p className="ui-mrow-kind">
              {[
                busyLine({ load1: m.load1, cpus: m.cpus ?? 0 }),
                C.known.now(m.memAvailableMb, m.diskFreeMb),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

/** A group is named only when it has machines, except this quiet line
 *  (redesign PRD section 4): no GPU is connected, and no price is shown,
 *  because none is read from a source yet. */
function GpuLine({ data }: { data: MachinesResponse }) {
  const reported = [data.computer, data.loki].filter((machine) => machine?.online && machine.gpus);
  const gpus = [
    ...reported.flatMap((machine) => machine?.gpus ?? []),
    ...data.known.filter((machine) => machine.online).flatMap((machine) => machine.gpus ?? []),
  ];
  if (gpus.length)
    return (
      <p className="ui-mgroup-title">
        GPUs · {[...new Set(gpus)].join(", ")} <WhereFrom of="gpus" />
      </p>
    );
  return reported.length ? <p className="ui-mgroup-title">{C.gpusNone}</p> : null;
}

/** Where each kind of job would go now, and why not elsewhere. */
function Placement({ data }: { data: MachinesResponse }) {
  return (
    <section aria-labelledby="placement-title">
      <h2 id="placement-title" className="ui-mgroup-title">
        {C.placement.title} <WhereFrom of="placement" readAt={data.readAt} />
      </h2>
      <p className="max-w-prose text-sm text-text-secondary">{C.placement.why}</p>
      <ul className="ui-compute-placement">
        {groupPlacement(data.placement).map((g) => (
          <li
            key={g.kinds.join()}
            className="ui-card-shell p-4 text-sm"
            data-placement={g.kinds.join(" ")}
          >
            <p className="font-medium">
              {g.machineName ?? C.placement.waits} ·{" "}
              <span className="font-normal text-text-secondary">
                {g.kinds.map((k) => lowerFirst(C.placement.kinds[k])).join(", ")}
              </span>
            </p>
            <p className="mt-1 text-text-secondary">{g.sentence}</p>
          </li>
        ))}
      </ul>
      {data.placement.some((p) => p.passedOver.some((d) => /did not report/.test(d.reason))) && (
        <p className="mt-3 text-sm">
          {C.placement.update}{" "}
          <Link href="/download" className="underline underline-offset-2">
            {C.computer.action}
          </Link>
        </p>
      )}
    </section>
  );
}

/** "Linux · 4 cores · at least 8 GB memory", as the browser reports it —
 *  only what it knows: no memory figure where it gives none, capped where it
 *  caps. Read on the client; the server has no browser to ask. */
function browserFacts(): string | null {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    userAgentData?: { platform?: string };
  };
  const platform = (nav.userAgentData?.platform || nav.platform || "")
    .replace(/^Linux.*/, "Linux")
    .replace(/^Win.*/, "Windows")
    .replace(/^Mac.*/, "macOS");
  const parts = [
    platform || null,
    nav.hardwareConcurrency ? `${nav.hardwareConcurrency} cores` : null,
    nav.deviceMemory ? `at least ${nav.deviceMemory} GB memory` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const noSubscribe = () => () => {};

function BrowserFacts() {
  const facts = useSyncExternalStore(noSubscribe, browserFacts, () => null);
  if (!facts) return null;
  return (
    <dl className="ui-machine-facts">
      <dt>{C.computer.fromBrowser}</dt>
      <dd>{facts}</dd>
    </dl>
  );
}
