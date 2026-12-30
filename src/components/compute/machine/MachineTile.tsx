"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import type { MachineCard } from "@/app/api/machines/route";
import { ComputeMeter } from "@/components/redesign/compute/ComputeMeter";
import { isCurrentMachine, useCurrentMachine } from "@/hooks/use-current-machine";
import { MachinePicture, MachineState } from "./look";
import { machineHref } from "@/lib/machines/machine-href";

/**
 * One machine on Compute: what it is called, whether it is on, how much disk
 * and memory are left. The whole card opens its page, where the rest is.
 */
export function MachineTile({ machine }: { machine: MachineCard }) {
  const current = useCurrentMachine();
  const here = isCurrentMachine(current, machine);
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const view = async () => {
    if (!machine.computer || !machine.online) return;
    setOpening(true);
    const res = await fetch("/api/remote/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        machineId: machine.computer,
        permission: "view",
        hostKind: "desktop",
      }),
    });
    const body = (await res.json().catch(() => null)) as { session?: { id: string } } | null;
    setOpening(false);
    if (res.ok && body?.session) router.push(`/compute/watch/${body.session.id}`);
  };
  const { about } = machine;
  // Loki Cloud is shared: an invited account sees what it gets of it.
  const shared = about.look === "cloud" && machine.disk === null && machine.memory === null;
  // The reading alone: what to do about it is on the machine's page.
  const care = machine.care[0]?.text.split(" · ")[0]?.replace(/\.$/, "");
  const improve = about.improve?.state === "short" ? about.improve.headline : null;
  const desktop = about.desktop;
  const osUpdateReady = Boolean(about.osUpdate?.ready);
  const versionLine =
    about.look === "cloud"
      ? null
      : desktop
        ? desktop.behind
          ? `Loki Desktop ${desktop.version} · Update to ${desktop.latest}`
          : `Loki Desktop ${desktop.version}`
        : !machine.server
          ? "Loki Desktop not installed"
          : null;
  const osLine = osUpdateReady ? `${about.osName ?? "Tlonix"} update ready` : null;
  return (
    <section className="ui-mtile" aria-label={machine.name}>
      <div className="flex items-center gap-4">
        <MachinePicture look={about.look} on={machine.online} />
        <span className="ui-mrow-id">
          <span className="flex flex-wrap items-center gap-2">
            <Link href={machineHref(about.key)} className="ui-mtile-link">
              {machine.name}
            </Link>
            {here && <span className="ui-tag">You are here</span>}
          </span>
          <MachineState m={machine} />
          {(versionLine || osLine) && (
            <span
              className={
                desktop?.behind || osUpdateReady
                  ? "text-xs text-status-warning"
                  : "text-xs text-text-tertiary"
              }
            >
              {[versionLine, osLine].filter(Boolean).join(" · ")}
            </span>
          )}
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
      </div>
      {machine.computer && !machine.server && (
        <div className="relative z-10 flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={!machine.online || opening}
            onClick={() => void view()}
          >
            View
          </button>
          <Link
            href={`/compute/machines/${encodeURIComponent(machine.about.key)}/control?machine=${encodeURIComponent(machine.computer)}`}
            className="ui-btn-secondary min-h-11"
          >
            Control
          </Link>
        </div>
      )}
      {shared ? (
        <p className="text-sm text-text-secondary">{machine.size}</p>
      ) : (
        <div className="flex gap-4">
          <ComputeMeter
            label="Disk"
            line={machine.disk}
            used={machine.diskUsed}
            of="machine-disk"
            readAt={machine.lastSeen}
          />
          <ComputeMeter
            label="Memory"
            line={machine.memory}
            used={machine.memoryUsed}
            of="machine-memory"
            readAt={machine.lastSeen}
          />
        </div>
      )}
      {machine.offload && machine.online ? (
        <p className="text-sm text-status-warning">{machine.offload.summary}</p>
      ) : (
        care && machine.online && <p className="text-sm text-status-warning">{care}</p>
      )}
      {improve && <p className="text-sm text-text-secondary">{improve}.</p>}
    </section>
  );
}
