"use client";

import { useState } from "react";
import { postJson } from "@/lib/api/fetch";
import { STALL_ACTS, STALL_LABEL, type StallAct, type StalledSession } from "@/lib/session-stall";

/** A session that went quiet, dealt with from the Inbox (R39). The server
 *  looks again first: one that works again is left alone, and it says so. */
export function StallAnswer({ session, onDone }: { session: StalledSession; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  async function act(what: StallAct) {
    setBusy(true);
    setSaid(null);
    try {
      const res = await postJson("/api/control/session-stall", { ...session, act: what });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      setSaid(body.message ?? body.error ?? "It was not sent.");
      if (res.ok) onDone();
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "It was not sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ui-dpanel-part" data-testid="stall-answer">
      <div className="grid grid-cols-2 gap-2">
        {STALL_ACTS.map((what) => (
          <button
            key={what}
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => void act(what)}
          >
            {STALL_LABEL[what]}
          </button>
        ))}
      </div>
      <p role="status">{said}</p>
    </div>
  );
}
