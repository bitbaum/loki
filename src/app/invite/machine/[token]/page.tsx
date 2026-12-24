"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn, signOut } from "next-auth/react";
import { StateCard } from "@/components/auth/StateCard";
import {
  AuthCard,
  AuthHeading,
  AuthLoadingCenter,
  AuthSecondaryButton,
  AuthShell,
  AuthSubmitButton,
} from "@/components/auth/AuthShell";
import { MACHINES_COPY } from "@/config/machines";
import { postJson, throwApiError } from "@/lib/api/fetch";

const C = MACHINES_COPY.sharing;

type InviteView = {
  computer: string;
  owner: string;
  invitedEmail: string | null;
  signedIn: boolean;
  canAccept: boolean;
  problem: string | null;
  reason: "ended" | "used" | "expired" | "own" | "wrong-account" | "yours" | null;
};

/** Where a person invited to a computer lands: what they get, what they do
 *  not, and one button. */
export default function MachineInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [view, setView] = useState<InviteView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const here = `/invite/machine/${token}`;

  const load = useCallback(() => {
    fetch(`/api/invitations/machine/${token}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as InviteView & { error?: string };
        if (!res.ok) throw new Error(data.error ?? C.linkNotValid);
        setView(data);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : C.linkNotValid));
  }, [token]);
  useEffect(load, [load]);

  async function accept() {
    setAccepting(true);
    setAcceptError(null);
    try {
      const res = await postJson(`/api/invitations/machine/${token}`, {});
      if (!res.ok) await throwApiError(res, C.notAccepted);
      router.push("/compute");
    } catch (e) {
      setAcceptError(e instanceof Error ? e.message : C.notAccepted);
      setAccepting(false);
    }
  }

  if (loadError)
    return (
      <StateCard
        title="This invitation link does not work"
        body={`${loadError} Ask the person who sent it for a new one.`}
        main={{ href: "/sign-in", label: "Sign in" }}
        other={{ href: "/", label: "See what Loki is" }}
      />
    );
  if (!view)
    return (
      <AuthShell>
        <AuthLoadingCenter />
      </AuthShell>
    );

  return (
    <AuthShell>
      <AuthHeading
        title={view.computer}
        description={
          view.reason === "own"
            ? "This is what the person you send it to will read."
            : `${view.owner} wants to share this computer with you.`
        }
      />
      <AuthCard>
        <div className="space-y-5">
          <ul className="ui-auth-list">
            {C.guestGets.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {!view.signedIn && (
            <>
              {view.invitedEmail && (
                <p className="ui-auth-note">
                  This invitation is for {view.invitedEmail}. Sign in with that account.
                </p>
              )}
              <AuthSubmitButton
                label="Sign in with OrangeCat"
                onClick={() => void signIn("orangecat", { callbackUrl: here })}
              />
            </>
          )}
          {view.canAccept && (
            <AuthSubmitButton
              label="Accept"
              loadingLabel="Accepting…"
              loading={accepting}
              onClick={() => void accept()}
            />
          )}
          {view.problem && (
            <>
              <p className={view.reason === "own" ? "ui-auth-body" : "ui-error"}>{view.problem}</p>
              {(view.reason === "own" || view.reason === "yours") && (
                <AuthSubmitButton label="Open Compute" onClick={() => router.push("/compute")} />
              )}
              {view.reason === "wrong-account" && (
                <AuthSecondaryButton
                  type="button"
                  className="w-full"
                  onClick={() => void signOut({ callbackUrl: here })}
                >
                  Sign out and switch account
                </AuthSecondaryButton>
              )}
            </>
          )}
          {acceptError && <p className="ui-error">{acceptError}</p>}
        </div>
      </AuthCard>
    </AuthShell>
  );
}
