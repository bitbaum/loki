"use client";

import { useState } from "react";
import Link from "next/link";
import type { MachineCard } from "@/app/api/machines/route";
import type { UpdateResult } from "@/app/api/machines/update/[id]/route";
import { MACHINES_COPY } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import { canBeAsked } from "@/lib/machines/app-update";

const C = MACHINES_COPY.appUpdate;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask the computer and wait for its word: it downloads the new version first. */
async function ask(computer: string, anyway: boolean): Promise<UpdateResult> {
  const r = await postJson("/api/machines/update", { computer, anyway }).catch(() => null);
  const sent = (await r?.json().catch(() => null)) as { resultUrl?: string; error?: string } | null;
  if (!r?.ok || !sent?.resultUrl) return { failed: sent?.error ?? C.noAnswer };
  const until = Date.now() + C.waitMs;
  while (Date.now() < until) {
    await pause(2000);
    const got = (await fetch(sent.resultUrl)
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as UpdateResult | null;
    if (got?.answer || got?.failed) return got;
  }
  return { failed: C.noAnswer };
}

/** Its Loki Desktop is not the newest: update it from here, wherever it stands. */
export function UpdateMachine({ machine }: { machine: MachineCard }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UpdateResult | null>(null);
  const desktop = machine.about.desktop;
  if (!desktop?.behind || !machine.computer) return null;
  if (machine.about.osName && /^tlonix\b/i.test(machine.about.osName.trim())) {
    return (
      <div className="ui-mrow gap-3 p-4">
        <div>
          <p className="font-medium text-text-primary">Update the Loki agent on {machine.name}</p>
          <p className="text-sm text-text-secondary">
            This computer updates with tlonix update. It is running Loki agent {desktop.version}.
          </p>
        </div>
      </div>
    );
  }

  const byHand = !canBeAsked(desktop.version);
  const go = async (anyway: boolean) => {
    setBusy(true);
    setResult(await ask(machine.computer!, anyway));
    setBusy(false);
  };
  const answer = result?.answer;
  const words = result?.failed ?? (answer && C.said(answer, machine.name));
  const link = byHand || answer?.state === "by-hand";
  return (
    <div className="ui-mrow gap-3 p-4">
      <div>
        <p className="font-medium text-text-primary">{C.title(desktop.latest)}</p>
        <p className="text-sm text-text-secondary" role="status">
          {busy ? C.asking : (words ?? (byHand ? C.once : machine.online ? C.why : C.off))}
        </p>
      </div>
      {link ? (
        <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
          {C.download}
        </Link>
      ) : answer?.state === "installing" || answer?.state === "password" ? null : (
        <button
          type="button"
          className="ui-btn-primary min-h-11 self-start"
          disabled={busy || !machine.online}
          onClick={() => void go(answer?.state === "busy")}
        >
          {busy ? C.updating : answer?.state === "busy" ? C.anyway : C.button}
        </button>
      )}
    </div>
  );
}
