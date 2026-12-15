"use client";

import { useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Cloud, Laptop, Server, Wrench } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { PageActionButton } from "@/components/ui/page-action";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { usePoll } from "@/hooks/use-poll";
import type { MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { MachineRow } from "./MachineRow";
import { ToolRow } from "./MachineCardView";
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
const AiQuotaSettings = dynamic(
  () => import("@/components/settings/AiQuotaSettings").then((m) => m.AiQuotaSettings),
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

export function MachinesView({
  subscriptions = null,
}: { subscriptions?: Array<{ id: string; name: string; status: string | null }> | null } = {}) {
  const [panel, setPanel] = useState("Machines");
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);
  const [adding, setAdding] = useState(false);
  const addTitle = useId();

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
        <div className="flex flex-col gap-5">
          <p className="text-sm text-text-secondary">
            {C.tools.intro}{" "}
            <Link href="/docs/compute#ai" className="underline underline-offset-2">
              {C.tools.learn}
            </Link>
            {" · "}
            <Link href="/models" className="underline underline-offset-2">
              {C.tools.modelsLink}
            </Link>
          </p>
          {!data && (
            <p className="text-sm text-text-secondary">
              {loading ? "Reading machines…" : "This did not load. Reload the page."}
            </p>
          )}
          {[data?.loki, data?.computer].map(
            (machine) =>
              machine && (
                <section key={machine.id} className="ui-card-shell p-4" data-inference={machine.id}>
                  <h2 className="font-medium">
                    {machine.name} · {machine.online ? "Online" : "Offline"}
                  </h2>
                  {machine.id === "cloud" && (
                    <p className="mt-1 text-sm text-text-secondary">
                      {data?.role === "operator" ? C.tools.cloudOwner : C.tools.cloudGuest}
                    </p>
                  )}
                  {machine.tools.length === 0 ? (
                    <p className="mt-3 text-sm text-text-secondary">{C.facts.notReported}</p>
                  ) : (
                    <ul className="ui-machine-engines mt-3" aria-label={C.tools.title}>
                      {machine.tools.map((tool) => (
                        <ToolRow
                          key={tool.id}
                          t={tool}
                          onChange={refetch}
                          terminalHref={`/terminal?source=${machine.id === "cloud" ? "cloud" : "machine"}`}
                          machineId={machine.id}
                        />
                      ))}
                    </ul>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" className="ui-btn-secondary min-h-11" onClick={refetch}>
                      {C.tools.checkNow}
                    </button>
                    <Link
                      href={`/terminal?source=${machine.id === "cloud" ? "cloud" : "machine"}`}
                      className="ui-btn-secondary min-h-11"
                    >
                      {C.tools.openTerminal}
                    </Link>
                  </div>
                </section>
              ),
          )}
          <section>
            <h2 className="ui-mgroup-title">Subscriptions</h2>
            <p className="text-sm text-text-secondary">
              All current billing records. A payment alone cannot confirm model access or remaining
              quota.
            </p>
            {subscriptions === null ? (
              <p>Open Money to unlock or check billing records.</p>
            ) : subscriptions.length ? (
              subscriptions.map((s) => (
                <p key={s.id} className="my-2">
                  {s.name} · {s.status ?? "Unknown"}
                </p>
              ))
            ) : (
              <p>No subscriptions recorded.</p>
            )}
            <Link className="ui-btn-secondary" href="/money">
              Manage subscriptions
            </Link>
          </section>
          {data?.role === "operator" && (
            <section>
              <h2 className="ui-mgroup-title">
                Server inference · separate from CLI subscriptions
              </h2>
              <AiQuotaSettings />
            </section>
          )}
        </div>
      ) : loading && !data ? (
        <p className="text-sm text-text-secondary">Looking at your machines…</p>
      ) : data ? (
        <div className="flex flex-col gap-5">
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
              {C.groups.computers} <span>{data.computer ? 1 : 0}</span>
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
          <p className="ui-mgroup-title">{C.gpusNone}</p>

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
        </div>
      ) : (
        <p className="text-sm text-text-secondary">Machines did not load. Reload the page.</p>
      )}

      {adding && (
        <Modal onClose={() => setAdding(false)} position="bottom-mobile" labelledBy={addTitle}>
          <h2 id={addTitle} className="text-base font-semibold text-text-primary">
            {C.add.title}
          </h2>
          <div className="ui-madd">
            <Laptop className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-text-primary">{C.add.computer.title}</p>
              <p className="text-sm text-text-secondary">{C.add.computer.why}</p>
              <p className="mt-1 text-sm text-text-secondary">{C.add.computer.goodFor}</p>
              <ol className="ui-install-steps mt-2">
                {C.computer.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <Link href="/download" className="ui-btn-primary mt-3 min-h-11">
                {C.computer.action}
              </Link>
            </div>
          </div>
          <div className="ui-madd">
            <Server className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-text-primary">{C.add.server.title}</p>
              <p className="text-sm text-text-secondary">{C.add.server.why}</p>
              <p className="mt-1 text-sm text-text-secondary">{C.add.server.goodFor}</p>
              <a
                href="#servers"
                className="ui-btn-secondary mt-3 min-h-11"
                onClick={() => setAdding(false)}
              >
                {C.add.server.action}
              </a>
            </div>
          </div>
          <details className="mt-3 text-sm text-text-secondary">
            <summary className="cursor-pointer">{C.add.notYet.title}</summary>
            <p className="mt-2">{C.add.notYet.body}</p>
          </details>
          <p className="mt-3 text-sm">
            <Link href="/docs/compute#machine" className="underline underline-offset-2">
              {C.add.learn}
            </Link>
          </p>
        </Modal>
      )}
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
