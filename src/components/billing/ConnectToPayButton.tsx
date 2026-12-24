"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

/**
 * The step before paying for someone whose Loki account has no OrangeCat
 * account behind it: the pass is granted to the OrangeCat account that pays.
 */
export function ConnectToPayButton({ here }: { here: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className="ui-public-cta w-full text-center"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void signIn("orangecat", { callbackUrl: here });
        }}
      >
        {busy ? "Opening OrangeCat…" : "Connect OrangeCat to pay"}
      </button>
      <p className="text-sm text-text-secondary">
        Plans are paid for on OrangeCat. Connect your account there once, so the plan reaches this
        one. You come back here to pay.
      </p>
    </div>
  );
}
