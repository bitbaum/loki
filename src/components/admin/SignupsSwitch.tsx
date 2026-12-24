"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";

/**
 * The one sign-ups switch, shown in Business › People and Settings › Admin.
 * It asks before it changes anything: opening lets strangers in.
 */
export function SignupsSwitch() {
  const [open, setOpen] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/switches")
      .then((r) => (r.ok ? (r.json() as Promise<{ signupsOpen: boolean }>) : Promise.reject()))
      .then((d) => {
        if (alive) setOpen(d.signupsOpen);
      })
      .catch(() => {
        if (alive) setNote("This could not be read just now. Open the page again.");
      });
    return () => {
      alive = false;
    };
  }, []);

  async function change() {
    if (open === null) return;
    setSaving(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/switches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signupsOpen: !open, was: open }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        signupsOpen?: boolean;
        error?: string;
      };
      if (typeof data.signupsOpen === "boolean") setOpen(data.signupsOpen);
      if (!res.ok) setNote(data.error ?? "Nothing was changed. Try again.");
    } catch {
      setNote("Nothing was changed. Check your connection and try again.");
    } finally {
      setSaving(false);
      setAsking(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {open === null ? (
        !note && <Loader2 className="ui-spinner-sm" aria-label="Loading" />
      ) : (
        <>
          <p className="text-base text-text-primary">
            {open ? "Sign-ups are open." : "Sign-ups are paused."}
          </p>
          <p className="text-sm text-text-secondary">
            {open
              ? "Anyone can make an account."
              : "Nobody new can make an account without an invitation; a new person is offered the waitlist."}
          </p>
          <button
            type="button"
            className="ui-btn-secondary min-h-11 self-start"
            onClick={() => setAsking(true)}
          >
            {open ? "Pause sign-ups" : "Open sign-ups"}
          </button>
        </>
      )}
      {note && (
        <p className="text-sm text-status-warning" role="status">
          {note}
        </p>
      )}
      {asking && open !== null && (
        <Modal
          onClose={() => setAsking(false)}
          size="sm"
          position="bottom-mobile"
          disableClose={saving}
          labelledBy="signups-ask-title"
        >
          <h2 id="signups-ask-title" className="text-base font-semibold text-text-primary">
            {open ? "Pause sign-ups?" : "Open sign-ups?"}
          </h2>
          <p className="text-sm text-text-secondary">
            {open
              ? "From now on a new person is offered the waitlist. Everybody who has an account keeps it."
              : "From now on anyone can make an account and use the free models. You can pause again at any time."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-primary min-h-11"
              disabled={saving}
              onClick={() => void change()}
            >
              {saving ? "Saving…" : open ? "Pause sign-ups" : "Open sign-ups"}
            </button>
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              disabled={saving}
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
