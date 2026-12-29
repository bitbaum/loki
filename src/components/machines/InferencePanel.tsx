"use client";

import Link from "next/link";
import type { MachinesResponse } from "@/app/api/machines/route";
import { cloudOwnerCopy, MACHINES_COPY as C } from "@/config/machines";
import { AiQuotaSettings } from "@/components/settings/AiQuotaSettings";
import { WhereFrom } from "@/components/ui/where-from";
import { CheckAiToolsButton, ToolRow } from "./MachineCardView";

/**
 * Compute → Inference: the AI tools each machine has, each with its state,
 * what the state means and the one thing to press (PRD compute-continuity
 * R930, R931). Loaded when the view is opened, so it does not weigh on the
 * page's first visit (the page-size ratchet).
 */
export function InferencePanel({
  data,
  loading,
  refetch,
  subscriptions,
}: {
  data: MachinesResponse | null;
  loading: boolean;
  refetch: () => void;
  subscriptions: Array<{ id: string; name: string; status: string | null }> | null;
}) {
  return (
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
      {[data?.loki, data?.computer, ...(data?.others ?? [])].map(
        (machine) =>
          machine && (
            <section
              key={machine.computer ?? machine.id}
              className="ui-card-shell p-4"
              data-inference={machine.computer ?? machine.id}
            >
              <h2 className="font-medium">
                {machine.name} · {machine.online ? "Online" : "Offline"}{" "}
                <WhereFrom of="machine-tools" readAt={machine.lastSeen} />
              </h2>
              {machine.id === "cloud" && (
                <p className="mt-1 text-sm text-text-secondary">
                  {data?.role === "operator" ? cloudOwnerCopy(data.cloudPlace) : C.tools.cloudGuest}
                </p>
              )}
              {machine.toolsChecked && (
                <p className="mt-1 text-sm text-status-warning">{machine.toolsChecked}</p>
              )}
              {machine.tools.length === 0 ? (
                <p className="mt-3 text-sm text-text-secondary">{C.facts.notReported}</p>
              ) : (
                <ul className="ui-machine-engines mt-3" aria-label={C.tools.title}>
                  {machine.tools.map((tool) => {
                    const termHref =
                      machine.id === "cloud"
                        ? "/terminal?source=cloud"
                        : machine.computer
                          ? `/terminal?source=machine&machine=${encodeURIComponent(machine.computer)}`
                          : "/terminal?source=machine";
                    return (
                      <ToolRow
                        key={tool.id}
                        t={tool}
                        onChange={refetch}
                        terminalHref={termHref}
                        machineId={machine.id}
                        computer={machine.computer}
                      />
                    );
                  })}
                </ul>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CheckAiToolsButton
                  machineId={machine.id}
                  computer={machine.computer}
                  lastSeen={machine.lastSeen}
                  onDone={refetch}
                />
                <Link
                  href={
                    machine.id === "cloud"
                      ? "/terminal?source=cloud"
                      : machine.computer
                        ? `/terminal?source=machine&machine=${encodeURIComponent(machine.computer)}`
                        : "/terminal?source=machine"
                  }
                  className="ui-btn-secondary min-h-11"
                >
                  Open the terminal on {machine.name}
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
          <h2 className="ui-mgroup-title">Server inference · separate from CLI subscriptions</h2>
          <AiQuotaSettings />
        </section>
      )}
    </div>
  );
}
