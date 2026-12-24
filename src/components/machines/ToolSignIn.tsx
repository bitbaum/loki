"use client";

import { useState } from "react";
import { MACHINES_COPY as C } from "@/config/machines";

/**
 * One press starts a tool's own sign-in on the machine (PRD compute-continuity
 * R931). The machine answers with a code and the company's page; the tool
 * keeps waiting there, and the row turns Ready on the machine's next report.
 */
export function useToolSignIn(
  tool: string,
  machineId: "cloud" | "local" | undefined,
  done: () => void,
  /** Which of the person's computers, when it is one of several. */
  computer?: string,
) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [link, setLink] = useState<{ code: string | null; url: string | null } | null>(null);
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const start = async () => {
    if (!machineId) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch("/api/control/providers/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: tool,
          channel: machineId,
          ...(computer ? { computer } : {}),
        }),
      });
      const j = (await r.json().catch(() => null)) as { error?: string; resultUrl?: string } | null;
      if (!r.ok || !j?.resultUrl) return setNote(j?.error ?? C.tools.signInFailed);
      for (let i = 0; i < 40; i++) {
        await pause(1500);
        const a = (await fetch(j.resultUrl)
          .then((x) => (x.ok ? x.json() : null))
          .catch(() => null)) as {
          status?: string;
          code?: string;
          url?: string;
          error?: string;
        } | null;
        if (a?.status === "ready") {
          setLink({ code: a.code ?? null, url: a.url ?? null });
          // The machine reports on its own beat; look again for a few minutes.
          for (let k = 0; k < 36; k++) {
            await pause(5000);
            done();
          }
          return;
        }
        if (a?.status === "error") return setNote(a.error ?? C.tools.signInFailed);
      }
      setNote(C.tools.signInNoAnswer);
    } finally {
      setBusy(false);
    }
  };
  return { busy, note, link, start };
}

/** The code to type and the company's page, or why there is none. */
export function ToolSignInSteps({
  signIn,
  label,
}: {
  signIn: Pick<ReturnType<typeof useToolSignIn>, "link" | "note">;
  label: string;
}) {
  return (
    <>
      {signIn.link && (
        <span className="mt-2 flex flex-col items-start gap-2 text-xs" role="status">
          {signIn.link.code && (
            <span>
              {C.tools.signInCode}{" "}
              <strong className="select-all text-sm tracking-wider text-text-primary">
                {signIn.link.code}
              </strong>
            </span>
          )}
          {signIn.link.url && (
            <a
              className="ui-btn-primary min-h-11 px-3"
              href={signIn.link.url}
              target="_blank"
              rel="noreferrer"
            >
              {C.tools.signInOpen(label)}
            </a>
          )}
          <span className="text-text-tertiary">{C.tools.signInWait}</span>
        </span>
      )}
      {signIn.note && (
        <span className="mt-1 block text-xs text-status-warning" role="status">
          {signIn.note}
        </span>
      )}
    </>
  );
}
