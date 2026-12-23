"use client";

import { ToolSignInSteps, useToolSignIn } from "@/components/machines/ToolSignIn";
import { MACHINES_COPY } from "@/config/machines";
import { loginPlan } from "@/lib/agents/provider-auth";
import type { SessionIndexRow } from "@/lib/session-index-load";

/**
 * The open session's AI tool is signed out: said in words over its own login
 * prompt, with the sign-in one press away (R105). A tool Loki cannot sign in
 * says to finish it on the screen below.
 */
export function SessionSignIn({
  session,
  channel,
}: {
  session: SessionIndexRow | null | undefined;
  channel: "cloud" | "local";
}) {
  return session?.waitingReason === "sign_in" && session.provider ? (
    <SignInBar key={session.id} tool={session.provider} name={session.providerName} at={channel} />
  ) : null;
}

function SignInBar({
  tool,
  name,
  at,
}: {
  tool: string;
  name: string | null | undefined;
  at: "cloud" | "local";
}) {
  const label = name ?? tool;
  const signIn = useToolSignIn(tool, at, () => {});
  const canStart = loginPlan(tool) !== null;
  return (
    <div className="ui-term-notice flex-wrap" role="status">
      <span className="ui-dot ui-dot-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-sm">
        <span className="block">
          {label} is signed out on this computer, so this session waits.
          {!canStart && " Finish its sign-in on the screen below."}
        </span>
        <ToolSignInSteps signIn={signIn} label={label} />
      </span>
      {canStart && !signIn.link && (
        <button
          type="button"
          className="ui-btn-secondary min-h-11 shrink-0"
          disabled={signIn.busy}
          onClick={() => void signIn.start()}
        >
          {signIn.busy ? MACHINES_COPY.tools.signingIn : `Sign in to ${label}`}
        </button>
      )}
    </div>
  );
}
