"use client";

import { Check } from "lucide-react";
import type { MachinesResponse } from "@/app/api/machines/route";
import { GetLokiHere } from "@/components/compute/machine/GetLokiHere";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { useFetch } from "@/hooks/use-fetch";
import { computeFound } from "@/lib/compute/is-that-everything";

const C = EXECUTOR_COPY.onboarding;

/**
 * The first computer: download, open, one yes in this same browser. What has
 * arrived is named here, and the way on is always open: nobody needs one.
 */
export function ConnectMachineStep({
  saving,
  onComplete,
}: {
  saving: boolean;
  onComplete: () => void;
}) {
  const { data } = useFetch<MachinesResponse>("/api/machines", { intervalMs: 5000 });
  const here = data ? computeFound(data).computers : [];
  return (
    <div className="space-y-4">
      <p className="ui-auth-body">{here.length ? C.another : C.intro}</p>
      {here.length > 0 && (
        <ul className="space-y-2" role="status">
          {here.map((name) => (
            <li key={name} className="ui-auth-status-banner">
              <Check className="h-4 w-4 shrink-0 text-status-positive" aria-hidden="true" />
              {C.added(name)}
            </li>
          ))}
        </ul>
      )}
      <div className="ui-auth-inset-panel">
        <GetLokiHere primary={here.length === 0} />
      </div>
      <button
        type="button"
        onClick={onComplete}
        disabled={saving}
        className={`${here.length ? "ui-auth-submit-btn" : "ui-auth-secondary-btn"} w-full`}
      >
        {saving ? "Opening…" : here.length ? C.finishLabel : C.later}
      </button>
    </div>
  );
}
