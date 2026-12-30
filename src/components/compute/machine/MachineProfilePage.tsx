"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Monitor, Pencil, SquareTerminal } from "lucide-react";
import type { MachineCard, MachinesResponse } from "@/app/api/machines/route";
import { MachineProjects } from "@/components/redesign/compute/MachineProjects";
import { EmptyState } from "@/components/ui/empty-state";
import { PageActionButton } from "@/components/ui/page-action";
import { PageLayout } from "@/components/ui/page-layout";
import { Section } from "@/components/ui/section-heading";
import { MACHINES_COPY } from "@/config/machines";
import { isCurrentMachine, useCurrentMachine } from "@/hooks/use-current-machine";
import { cannotHostReason, controlOffer, machineCanControl } from "@/lib/remote-capability";
import { usePoll } from "@/hooks/use-poll";
import type { ServerView } from "@/lib/machines/own-servers";
import { MachinePicture, MachineState } from "./look";
import { MachineFacts, MachineSeen } from "./MachineFacts";
import { MachineImprove } from "./MachineImprove";
import { MachineNow } from "./MachineNow";
import { MachineSecurity } from "./MachineSecurity";
import { MachineUpkeep } from "./MachineUpkeep";
import { MachineRuns, MachineTools } from "./MachineWork";
import { EditMachine } from "./NameMachine";
import { RemoveMachine } from "./RemoveMachine";
import { RentedAs, ServerProfilePage } from "./ServerProfilePage";

/** Its own chunk: most computers are shared with nobody. */
const MachineSharing = dynamic(() => import("@/components/redesign/compute/MachineSharing"));
/** Lazy-loaded only when the owner clicks "View & control screen" on this machine. */
const RemoteViewer = dynamic(() =>
  import("@/components/compute/remote/RemoteViewer").then((m) => m.RemoteViewer),
);
const MachineAway = dynamic(() => import("./MachineAway").then((m) => m.MachineAway));

const C = MACHINES_COPY.profile;
const BACK = { href: "/compute", label: MACHINES_COPY.title };

/** The machine at this address: its own id, or "cloud". */
const machineAt = (data: MachinesResponse, key: string): MachineCard | null =>
  [data.computer, data.loki, ...(data.others ?? [])].find((m) => m?.about.key === key) ?? null;

const serversOf = (data: MachinesResponse): ServerView[] => [
  ...(data.servers.connected && data.servers.ok ? data.servers.list : []),
  ...(data.typedServers ?? []),
];

/** What it is, unless that is already its name. */
const modelOf = (m: MachineCard): string | null => {
  const model = m.about.groups
    .flatMap((g) => g.facts)
    .find((f) => f.label === C.facts.model)?.value;
  return model && !m.name.startsWith(model) ? model : null;
};

/** One machine: its name, how it is doing, what runs on it and what it is. */
export function MachineProfilePage({ machineKey }: { machineKey: string }) {
  const router = useRouter();
  const current = useCurrentMachine();
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);
  const [editing, setEditing] = useState(false);
  const [screenOpen, setScreenOpen] = useState(false);
  const servers = data ? serversOf(data) : [];
  const server = servers.find((s) => s.key === machineKey);
  // A rented server Loki works on is one machine, whichever address opened it.
  const machine = data && machineAt(data, server?.machineKey ?? machineKey);
  const read = Boolean(machine);

  // A link to a section (#sharing) arrives before the section does: the page
  // is empty until the machine is read, so the browser has nothing to jump to.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (read && id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [read]);

  if (!machine) {
    if (server) return <ServerProfilePage server={server} onChange={refetch} />;
    if (loading && !data)
      return (
        <PageLayout title={MACHINES_COPY.title} back={BACK} pushed>
          <div className="ui-card-shell min-h-24 p-4" role="status" aria-busy="true">
            <p className="text-sm text-text-secondary">Reading this machine…</p>
          </div>
        </PageLayout>
      );
    return (
      <PageLayout title={MACHINES_COPY.title} back={BACK} pushed>
        <EmptyState
          title={data ? C.gone : "This machine could not be read"}
          action={
            data ? (
              <Link href={BACK.href} className="ui-btn-primary min-h-11">
                {C.back}
              </Link>
            ) : (
              <button type="button" className="ui-btn-primary min-h-11" onClick={refetch}>
                Try again
              </button>
            )
          }
        >
          {data ? C.goneWhy : "Nothing was stopped or changed."}
        </EmptyState>
      </PageLayout>
    );
  }

  const { about } = machine;
  return (
    <PageLayout
      title={machine.name}
      back={BACK}
      pushed
      action={
        about.canName && !editing ? (
          <PageActionButton label={C.rename} icon={Pencil} onClick={() => setEditing(true)} />
        ) : undefined
      }
    >
      {editing ? (
        <EditMachine
          machine={machine}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            refetch();
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <MachinePicture look={about.look} on={machine.online} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <MachineState m={machine} />
                {isCurrentMachine(current, machine) && <span className="ui-tag">You are here</span>}
              </div>
              <p className="text-sm text-text-secondary">
                {[machine.kind, modelOf(machine)].filter(Boolean).join(" · ")}
              </p>
              {about.note ? (
                <p className="break-words text-sm text-text-primary">{about.note}</p>
              ) : (
                about.canName && (
                  <button
                    type="button"
                    className="ui-btn-ghost -ml-2 min-h-11 self-start px-2 text-sm"
                    onClick={() => setEditing(true)}
                  >
                    {C.addNote}
                  </button>
                )
              )}
            </div>
          </div>
          {machine.online && (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={
                  machine.id === "cloud"
                    ? "/terminal?source=cloud"
                    : machine.computer
                      ? `/terminal?source=machine&machine=${encodeURIComponent(machine.computer)}`
                      : "/terminal?source=machine"
                }
                className="ui-btn-primary min-h-11"
              >
                <SquareTerminal className="h-4 w-4" aria-hidden="true" />
                Open terminal
              </Link>
              {machine.id !== "cloud" &&
                machine.computer &&
                controlOffer({
                  version: machine.version,
                  screen: machine.screen,
                  headless: machine.server,
                }) === "control" && (
                  <Link
                    href={`/compute/machines/${encodeURIComponent(machine.about.key)}/control?machine=${encodeURIComponent(machine.computer)}`}
                    className="ui-btn-secondary min-h-11"
                  >
                    <Monitor className="h-4 w-4" aria-hidden="true" />
                    Control
                  </Link>
                )}
              {machine.id !== "cloud" &&
                machine.computer &&
                controlOffer({
                  version: machine.version,
                  screen: machine.screen,
                  headless: machine.server,
                }) === "control" && (
                  <Link
                    href={`/compute/machines/${encodeURIComponent(machine.about.key)}/control?machine=${encodeURIComponent(machine.computer)}`}
                    className="ui-btn-secondary min-h-11"
                  >
                    View
                  </Link>
                )}
              {machine.id !== "cloud" &&
                machine.computer &&
                cannotHostReason({
                  name: machine.name,
                  online: machine.online,
                  version: machine.version,
                  screen: machine.screen,
                  osName: machine.about.osName,
                  headless: machine.server,
                }) && (
                  <p className="text-sm text-text-secondary">
                    {cannotHostReason({
                      name: machine.name,
                      online: machine.online,
                      version: machine.version,
                      screen: machine.screen,
                      osName: machine.about.osName,
                      headless: machine.server,
                    })}
                  </p>
                )}
              {machine.id !== "cloud" &&
                machine.computer &&
                controlOffer({
                  version: machine.version,
                  screen: machine.screen,
                  headless: machine.server,
                }) === "control" &&
                !machineCanControl(machine.screen) && (
                  <p className="text-sm text-text-secondary">
                    Watching works. Keyboard and mouse control is not supported on this computer
                    yet.
                  </p>
                )}
            </div>
          )}
        </div>
      )}

      <div className="ui-compute">
        <div className="ui-compute-main">
          <MachineNow
            machine={machine}
            restartWaiting={machine.id === "cloud" ? data.restartWaiting : null}
            onChange={refetch}
          />
          <MachineImprove machine={machine} />
          {machine.online && machine.id !== "cloud" && (
            <Section title="Display & remote control" className="flex flex-col gap-3">
              <div className="ui-mrow gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-text-secondary">
                    Watch {machine.name}&apos;s desktop and click, scroll, or type on it remotely.
                  </p>
                  <button
                    type="button"
                    className="ui-btn-secondary min-h-11 shrink-0"
                    onClick={() => setScreenOpen((open) => !open)}
                  >
                    <Monitor className="h-4 w-4" aria-hidden="true" />
                    {screenOpen ? "Hide screen" : "View"}
                  </button>
                </div>
                {machine.computer && (
                  <MachineAway
                    machineId={machine.computer}
                    viewOn={machine.allowViewAway === true}
                    controlOn={machine.allowControlAway === true}
                  />
                )}
                {screenOpen && machine.computer && (
                  <div className="min-h-80">
                    <RemoteViewer
                      machineId={machine.computer}
                      machineName={machine.name}
                      permission="view"
                    />
                  </div>
                )}
              </div>
            </Section>
          )}
          <MachineRuns machine={machine} />
          {machine.online && machine.topProcesses && machine.topProcesses.length > 0 && (
            <Section title="Running apps & processes" className="flex flex-col gap-3">
              <div className="ui-mrow divide-y divide-border-subtle">
                {machine.topProcesses.map((proc) => (
                  <div
                    key={proc.name}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <span className="min-w-0 truncate font-medium text-text-primary">
                      {proc.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-text-secondary">
                      {proc.memMb >= 1024
                        ? `${(proc.memMb / 1024).toFixed(1)} GB`
                        : `${proc.memMb} MB`}{" "}
                      · {proc.cpuPct.toFixed(0)}% CPU
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          )}
          <MachineTools machine={machine} onChange={refetch} />
          {machine.computer && (
            <MachineProjects computer={machine.computer} server={machine.server ?? false} />
          )}
        </div>
        <div className="ui-compute-side">
          <MachineSecurity machine={machine} />
          <MachineFacts machine={machine} />
          <RentedAs server={servers.find((s) => s.machineKey === about.key)} />
          <MachineSeen machine={machine} />
          {machine.shareable && (
            <div id="sharing">
              <Section title={C.sharing}>
                <MachineSharing computer={machine.computer} name={machine.name} />
              </Section>
            </div>
          )}
          <MachineUpkeep machine={machine} view={data} />
          {about.canRemove && (
            <RemoveMachine
              machineKey={about.key}
              name={machine.name}
              onRemoved={() => router.push(BACK.href)}
            />
          )}
        </div>
      </div>
    </PageLayout>
  );
}
