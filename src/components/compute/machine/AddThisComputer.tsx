"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthCard, AuthHeading } from "@/components/auth/AuthShell";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
import { MACHINES_COPY } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import { returnAddress, type ConnectAsk } from "@/lib/machines/desktop-return";

const C = MACHINES_COPY.add.here;

/** "Is this computer yours?" One yes adds it and signs its Loki Desktop in. */
export function AddThisComputer({
  ask,
  account,
  done = false,
}: {
  ask?: ConnectAsk;
  account?: string | null;
  done?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<"no" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const yes = async (to: ConnectAsk) => {
    setBusy(true);
    setError(null);
    const res = await postJson("/api/agent-tokens/desktop", {
      challenge: to.challenge,
      name: to.name,
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { grant?: string; error?: string } | null;
    if (res?.ok && body?.grant) {
      // Back to the Loki Desktop on this computer, and nowhere else.
      window.location.assign(returnAddress(to, body.grant));
      return;
    }
    setBusy(false);
    setError(body?.error ?? C.failed);
  };

  const page = done ? C.done : said === "no" ? C.refused : !ask ? C.broken : null;
  if (page || !ask)
    return (
      <AuthPage>
        <AuthHeading title={(page ?? C.broken).title} description={(page ?? C.broken).body} />
        <Link href="/compute" className="ui-auth-secondary-btn">
          {C.see}
        </Link>
      </AuthPage>
    );

  return (
    <AuthPage>
      <AuthHeading title={C.title} description={C.body(ask.name)} />
      <AuthCard>
        <div className="space-y-3">
          {account && <p className="ui-auth-hint">{C.account(account)}</p>}
          <button
            type="button"
            className="ui-auth-submit-btn w-full"
            disabled={busy}
            onClick={() => void yes(ask)}
          >
            {busy ? C.adding : C.yes}
          </button>
          <button
            type="button"
            className="ui-auth-secondary-btn w-full"
            disabled={busy}
            onClick={() => setSaid("no")}
          >
            {C.no}
          </button>
          {error && (
            <p role="alert" className="ui-error">
              {error}
            </p>
          )}
          <p className="ui-auth-hint">{C.warning}</p>
        </div>
      </AuthCard>
    </AuthPage>
  );
}
