"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { AwarenessPicture } from "@/lib/awareness/picture";
import { List, ListRow } from "@/components/ui/list-row";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Cloud, Laptop, Wrench } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { PageActionButton } from "@/components/ui/page-action";
import { Segmented } from "@/components/ui/segmented";
import { usePoll } from "@/hooks/use-poll";
import type { MachinesResponse } from "@/app/api/machines/route";
import { formatReset } from "@/lib/tool-state-label";
import { MACHINES_COPY as C } from "@/config/machines";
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
 * own, which says how to add one.
 */
// The page opens on Machines. The other two views load when they are opened,
// so they do not weigh on every visit (the page-size ratchet, R22).
const SpeedPanel = dynamic(() => import("./SpeedPanel").then((m) => m.SpeedPanel), { ssr: false });
const InferencePanel = dynamic(() => import("./InferencePanel").then((m) => m.InferencePanel), {
  ssr: false,
});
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

function ciResult(job: { status: string; conclusion: string | null }): string {
  if (job.status === "in_progress" || job.status === "queued" || job.status === "waiting") {
    return job.status === "in_progress" ? "running" : "waiting";
  }
  if (job.conclusion === "success") return "passed";
  if (job.conclusion === "failure") return "failed";
  if (job.conclusion) return job.conclusion;
  return job.status;
}

export function ComputePicture({ picture }: { picture: AwarenessPicture }) {
  const waiting = picture.sessions.filter(
    (s) => s.state === "waiting" || s.state === "queued" || s.state === "stalled",
  );
  const outside = picture.sessions.filter((s) => s.outside);
  const byProject = new Map<string, typeof waiting>();
  for (const session of waiting) {
    const key = session.project || "No project";
    byProject.set(key, [...(byProject.get(key) ?? []), session]);
  }
  return (
    <section className="ui-mgroup" aria-labelledby="machines-picture">
      <h2 id="machines-picture" className="ui-mgroup-title">
        What is going on
      </h2>
      <p className="text-sm text-text-secondary">{picture.idleLine}</p>
      {picture.projects.map((project) => (
        <p key={project.key} className="text-sm text-text-secondary">
          {project.key}:{" "}
          {project.done.value ? `${project.done.value.length} done` : project.done.unknownWhy}
          {project.left.value ? ` · ${project.left.value.length} left` : ""}
        </p>
      ))}
      {picture.tools.map((tool) => (
        <p key={`${tool.machine}-${tool.id}`} className="text-sm text-text-secondary">
          {tool.id} on {tool.machine === "cloud" ? "Loki Cloud" : "Computer"}: {tool.state}
          {tool.remaining === null ? "" : ` · ${Math.round(tool.remaining * 100)}% left`}
          {formatReset(tool.resetsAt) ? ` · resets ${formatReset(tool.resetsAt)}` : ""}
        </p>
      ))}
      {[...byProject.entries()].map(([project, rows]) => (
        <p key={project} className="text-sm text-text-secondary">
          {project}: {rows.length} waiting
          {rows[0]?.title ? ` · ${rows[0].title}` : ""}
        </p>
      ))}
      {outside.length > 0 ? (
        <p className="text-sm text-text-secondary">
          {outside.length} AI tool {outside.length === 1 ? "process is" : "processes are"} running
          outside a Loki session
          {outside[0]?.folder ? `, in ${outside[0].folder}` : ""}. They were not started from a
          project tab.
        </p>
      ) : null}
    </section>
  );
}

const KNOWN_WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const shortWhen = (iso: string) => KNOWN_WHEN.format(new Date(iso));

export function MachinesView({
  subscriptions = null,
}: { subscriptions?: Array<{ id: string; name: string; status: string | null }> | null } = {}) {
  const [panel, setPanel] = useState("Machines");
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);
  const [adding, setAdding] = useState(false);
  const [picture, setPicture] = useState<AwarenessPicture | null>(null);
  useEffect(() => {
    void fetch("/api/awareness", { cache: "no-store" })
      .then((r) => r.json())
      .then((body: { picture?: AwarenessPicture }) => {
        if (body.picture) setPicture(body.picture);
      })
      .catch(() => undefined);
  }, []);

  return (
    <PageLayout
      title={C.title}
      subtitle={data?.building ?? C.intro}
      maxWidth="max-w-6xl"
      // The page's one action, in the shared shape: a round "+" in the top bar
      // on a phone, a pill with its words from md up. As a full button it left
      // the phone's title three letters ("Machi…", seen 11 Dec in the app).
      action={<PageActionButton label={C.add.button} onClick={() => setAdding(true)} />}
    >
      <div className="mb-4">
        <Segmented
          label="Compute views"
          options={["Machines", "Inference", "Speed"].map((name) => ({
            id: name,
            label: name,
          }))}
          value={panel}
          onChange={setPanel}
        />
      </div>
      {panel === "Speed" ? (
        <SpeedPanel />
      ) : panel === "Inference" ? (
        <InferencePanel
          data={data}
          loading={loading}
          refetch={refetch}
          subscriptions={subscriptions}
        />
      ) : loading && !data ? (
        <p className="text-sm text-text-secondary">Looking at your machines…</p>
      ) : data ? (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-text-secondary" role="status">
            {data.idleLine}
          </p>
          {picture ? <ComputePicture picture={picture} /> : null}
          <section className="ui-mgroup" aria-labelledby="machines-ci">
            <h2 id="machines-ci" className="ui-mgroup-title">
              CI
            </h2>
            {data.ciError ? (
              <p className="text-sm text-text-secondary">{data.ciError}</p>
            ) : data.ciJobs?.length ? (
              <ul>
                {data.ciJobs.map((job) => (
                  <li key={job.id} className="text-sm text-text-secondary">
                    {job.repo}
                    {job.pr ? ` · PR #${job.pr}` : ""} · {job.name} ·{" "}
                    {job.runner ?? "runner unknown"} · {ciResult(job)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-text-secondary">No recent GitHub Actions jobs.</p>
            )}
          </section>
          <section className="ui-mgroup" aria-labelledby="machines-swap">
            <h2 id="machines-swap" className="ui-mgroup-title">
              Swap by product
            </h2>
            {data.productSwap?.length ? (
              <ul>
                {data.productSwap.map((row) => (
                  <li key={row.unit} className="text-sm text-text-secondary">
                    {row.unit}: {row.swapMb === null ? "not reported" : `${row.swapMb} MB`}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-text-secondary">
                The runner has not reported swap by product yet.
              </p>
            )}
          </section>
          {data.productLimits?.length ? (
            <p className="text-sm text-text-secondary">
              Live products:{" "}
              {data.productLimits
                .map((row) => `${row.unit} ${row.memoryMax} memory, ${row.cpuQuota} CPU`)
                .join(" · ")}
            </p>
          ) : null}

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
                  className="ui-btn-secondary min-h-9 shrink-0 px-3 text-xs"
                >
                  {C.seeSessions}
                </Link>
              )}
            </p>
          )}

          <section className="ui-mgroup" aria-labelledby="machines-computers">
            <h2 id="machines-computers" className="ui-mgroup-title">
              {C.groups.computers}{" "}
              <span>{data.known.length > 1 ? data.known.length : data.computer ? 1 : 0}</span>
            </h2>
            {data.computer ? (
              <MachineRow m={data.computer} icon={Laptop} onChange={refetch} />
            ) : (
              <div className="ui-mrow ui-mrow-empty">
                <p className="ui-mrow-name">
                  {C.computer.title}{" "}
                  <span className="ui-machine-optional">{C.computer.optional}</span>
                </p>
                <p className="ui-mrow-kind">{C.computer.why}</p>
                <BrowserFacts />
                <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
                  {C.computer.action}
                </Link>
              </div>
            )}
            {data.known.length > 1 && (
              <div className="border-border mt-3 rounded-xl border p-3" data-known-machines>
                <h3 className="text-text-primary text-sm font-semibold">
                  {C.known.heading(data.known.length)}
                </h3>
                <p className="text-text-secondary mt-1 max-w-prose text-xs">{C.known.why}</p>
                <ul className="mt-2 flex flex-col">
                  {data.known.map((m) => (
                    <li
                      key={m.id}
                      data-known-machine={m.id}
                      className="border-border flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 border-t py-2 text-sm first:border-t-0"
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${m.online ? "bg-status-positive" : "bg-text-tertiary"}`}
                      />
                      <span className="text-text-primary min-w-0 font-medium break-words">
                        {m.name ?? C.known.unnamed}
                      </span>
                      <span className="text-text-secondary text-xs">
                        {m.online ? C.known.on : C.known.off(shortWhen(m.lastSeenAt))}
                      </span>
                      <span className="text-text-tertiary text-xs">
                        {m.legacy ? C.known.legacy : C.known.size(m.cpus, m.memTotalMb)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="ui-mgroup" aria-labelledby="machines-servers">
            <h2 id="machines-servers" className="ui-mgroup-title">
              {C.groups.servers}{" "}
              <span>
                {(data.loki ? 1 : 0) +
                  (data.servers.connected && data.servers.ok ? data.servers.list.length : 0)}
              </span>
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

          {/* A group is named only when it has machines, except this quiet
              line (redesign PRD section 4): no GPU is connected, and no price
              is shown, because none is read from a source yet. */}
          {(() => {
            const reported = [data.computer, data.loki].filter(
              (machine) => machine?.online && machine.gpus,
            );
            const gpus = [
              ...reported.flatMap((machine) => machine?.gpus ?? []),
              ...data.known
                .filter((machine) => machine.online)
                .flatMap((machine) => machine.gpus ?? []),
            ];
            return gpus.length ? (
              <p className="ui-mgroup-title">GPUs · {[...new Set(gpus)].join(", ")}</p>
            ) : reported.length ? (
              <p className="ui-mgroup-title">{C.gpusNone}</p>
            ) : null;
          })()}

          {(data.placement?.length ?? 0) > 0 && (
            <section aria-labelledby="placement-title">
              <h2 id="placement-title" className="ui-mgroup-title">
                {C.placement.title}
              </h2>
              <p className="text-sm text-text-secondary">{C.placement.why}</p>
              <ul className="mt-3 flex flex-col gap-2">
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
              {data.placement.some((p) =>
                p.passedOver.some((d) => /did not report/.test(d.reason)),
              ) && (
                <p className="mt-3 text-sm">
                  {C.placement.update}{" "}
                  <Link href="/download" className="underline underline-offset-2">
                    {C.computer.action}
                  </Link>
                </p>
              )}
            </section>
          )}
          <section className="ui-mgroup" aria-labelledby="machines-more">
            <h2 id="machines-more" className="ui-mgroup-title">
              Also here
            </h2>
            <List>
              <ListRow
                href="/robots"
                title="Robots"
                secondary="Vacuums and other robots, where they are and what they do"
                chevron
              />
              <ListRow
                href="/system"
                title="System health"
                secondary="Every check Loki runs on itself, and what failed"
                chevron
              />
              <ListRow
                href="/packages"
                title="Shared packages"
                secondary="The versions each project uses"
                chevron
              />
            </List>
          </section>
        </div>
      ) : (
        <p className="text-sm text-text-secondary">Machines did not load. Reload the page.</p>
      )}

      {adding && <AddMachineDialog onClose={() => setAdding(false)} />}
    </PageLayout>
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
