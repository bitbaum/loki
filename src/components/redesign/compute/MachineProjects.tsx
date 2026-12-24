"use client";

import { useState } from "react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { MACHINES_COPY } from "@/config/machines";
import { useFetch } from "@/hooks/use-fetch";
import { patchJson } from "@/lib/api/fetch";
import { projectsOn, type ProjectPlace } from "@/lib/machines/projects-here";

const C = MACHINES_COPY.projectsHere;

/**
 * Which projects do their work on this computer, chosen from the computer
 * itself. It is the project's own setting ("Which computer"), seen from the
 * other side: one stored choice, two places to change it.
 */
export function MachineProjects({ computer, server }: { computer: string; server: boolean }) {
  const { data, refetch } = useFetch<ProjectPlace[]>("/api/user-projects");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!Array.isArray(data) || data.length === 0) return null;
  const { here, elsewhere } = projectsOn(data, computer);

  const put = async (id: string, change: { builderPref?: "local"; machinePref: string | null }) => {
    setBusy(true);
    setFailed(false);
    const res = await patchJson(`/api/user-projects/${id}`, change).catch(() => null);
    setFailed(!res?.ok);
    setBusy(false);
    refetch();
  };

  return (
    <section className="flex flex-col gap-2" aria-label={C.title}>
      <h3 className="ui-machine-engines-title">{C.title}</h3>
      {here.length === 0 ? (
        <p className="text-sm text-text-tertiary">{C.none}</p>
      ) : (
        <ul className="flex flex-col">
          {here.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-text-primary">{p.name}</span>
              <button
                type="button"
                className="ui-btn-ghost min-h-11 shrink-0"
                aria-label={`${C.takeOff}: ${p.name}`}
                disabled={busy}
                onClick={() => void put(p.id, { machinePref: null })}
              >
                {C.takeOff}
              </button>
            </li>
          ))}
        </ul>
      )}
      {elsewhere.length > 0 && (
        <ChoiceMenu
          label={C.add}
          align="start"
          bare
          value=""
          options={[
            { value: "", label: C.add },
            ...elsewhere.map((p) => ({ value: p.id, label: p.name })),
          ]}
          onChange={(id) => {
            if (id && !busy) void put(id, { builderPref: "local", machinePref: computer });
          }}
        />
      )}
      <p className="text-xs text-text-tertiary">{server ? C.whyServer : C.whyComputer}</p>
      {failed && (
        <p className="text-sm text-status-warning" role="alert">
          {C.failed}
        </p>
      )}
    </section>
  );
}
