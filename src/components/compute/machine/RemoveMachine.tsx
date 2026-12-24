"use client";

import { useState } from "react";
import { MACHINES_COPY } from "@/config/machines";
import { deleteJson } from "@/lib/api/fetch";

const C = MACHINES_COPY.profile;

/** Forget the machine on this account, asked twice and said in full first. */
export function RemoveMachine({
  machineKey,
  name,
  onRemoved,
  url = `/api/machines/${encodeURIComponent(machineKey)}`,
  words = C,
}: {
  machineKey: string;
  name: string;
  onRemoved: () => void;
  url?: string;
  words?: { remove: string; removeAsk: (name: string) => string; removeWhy: string };
}) {
  const [step, setStep] = useState<"closed" | "asking" | "removing" | "failed">("closed");
  if (step === "closed")
    return (
      <button
        type="button"
        className="ui-btn-ghost min-h-11 self-start text-status-negative"
        onClick={() => setStep("asking")}
      >
        {words.remove}
      </button>
    );
  const remove = async () => {
    setStep("removing");
    const res = await deleteJson(url).catch(() => null);
    if (res?.ok) onRemoved();
    else setStep("failed");
  };
  return (
    <section className="ui-mrow gap-3 p-4" aria-label={words.remove}>
      <p className="font-medium text-text-primary">{words.removeAsk(name)}</p>
      <p className="text-sm text-text-secondary">{words.removeWhy}</p>
      {step === "failed" && (
        <p className="ui-error" role="alert">
          {C.removeFailed}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="ui-btn-danger min-h-11"
          disabled={step === "removing"}
          onClick={() => void remove()}
        >
          {step === "removing" ? C.removing : C.removeYes}
        </button>
        <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setStep("closed")}>
          {C.cancel}
        </button>
      </div>
    </section>
  );
}
