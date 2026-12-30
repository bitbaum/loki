"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthCard, AuthHeading } from "@/components/auth/AuthShell";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
import { MACHINES_COPY } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import { DESKTOP_REFUSED, returnAddress, type ConnectAsk } from "@/lib/machines/desktop-return";

const C = MACHINES_COPY.add.here;

/** "Is this computer yours?" One yes adds it and signs its Loki Desktop in. */
export function AddThisComputer({
  ask,
  account,
  said: answered = null,
  replaceName = null,
}: {
  ask?: ConnectAsk;
  account?: string | null;
  /** The page after the answer. */
  said?: "done" | "no" | null;
  /** The computer this yes replaces, named by the server. */
  replaceName?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(answered);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  const yes = async (to: ConnectAsk) => {
    if (replaceName && !confirmed) {
      setError("Confirm that this replaces the computer named here.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await postJson("/api/agent-tokens/desktop", {
      challenge: to.challenge,
      name: to.name,
      ...(to.replaceMachineId ? { replaceMachineId: to.replaceMachineId } : {}),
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

  const no = (to: ConnectAsk) => {
    // Loki Desktop hears it too, or it waits for a yes that never comes.
    if (to.hearsNo) window.location.assign(returnAddress(to, DESKTOP_REFUSED));
    else setSaid("no");
  };

  const page = said === "done" ? C.done : said === "no" ? C.refused : !ask ? C.broken : null;
  if (page || !ask)
    return (
      <AuthPage questionOnly>
        <AuthHeading title={(page ?? C.broken).title} description={(page ?? C.broken).body} />
        <Link href="/compute" className="ui-auth-secondary-btn">
          {C.see}
        </Link>
      </AuthPage>
    );

  return (
    <AuthPage questionOnly>
      <AuthHeading title={C.title} description={C.body(ask.name)} />
      <AuthCard>
        <div className="space-y-3">
          {account && <p className="ui-auth-hint">{C.account(account)}</p>}
          {replaceName && (
            <label className="flex items-start gap-2 text-sm text-text-secondary">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>Replace {replaceName}. Its name, shares and listings stay.</span>
            </label>
          )}
          <button
            type="button"
            className="ui-auth-submit-btn w-full"
            disabled={busy || Boolean(replaceName && !confirmed)}
            onClick={() => void yes(ask)}
          >
            {busy ? C.adding : C.yes}
          </button>
          <button
            type="button"
            className="ui-auth-secondary-btn w-full"
            disabled={busy}
            onClick={() => no(ask)}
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
