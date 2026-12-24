"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";

/** "Improve this app" (R16.3): asks once, then opens the session that does it. */
export function ImproveButton({ app, going }: { app: string; going: string | null }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/improve", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { href?: string; error?: string };
      if (res.ok && data.href) {
        router.push(data.href);
        return;
      }
      setError(data.error ?? "The run did not start. Try again.");
    } catch {
      setError("The run did not start. Check your connection and try again.");
    }
    setBusy(false);
  }

  if (going)
    return (
      <button
        type="button"
        className="ui-btn-secondary min-h-11 self-start"
        onClick={() => router.push(going)}
      >
        Open the run that is going
      </button>
    );

  return (
    <>
      <button
        type="button"
        className="ui-btn-secondary min-h-11 self-start"
        onClick={() => setAsking(true)}
      >
        Improve this app
      </button>
      {asking && (
        <Modal
          onClose={() => setAsking(false)}
          size="sm"
          position="bottom-mobile"
          disableClose={busy}
          labelledBy="improve-title"
        >
          <h2 id="improve-title" className="text-base font-semibold text-text-primary">
            Improve {app}?
          </h2>
          <p className="text-sm text-text-secondary">
            One session looks at the live app and its code, makes a few changes and leaves them as a
            draft for you. It is told not to merge, deploy or delete anything. It uses your own AI
            plan.
          </p>
          {error && (
            <p className="ui-error text-sm" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-primary min-h-11"
              disabled={busy}
              onClick={() => void start()}
            >
              {busy ? "Starting…" : "Start"}
            </button>
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              disabled={busy}
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
