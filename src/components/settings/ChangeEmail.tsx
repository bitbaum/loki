"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { sharedAuthClient } from "@/lib/auth/shared/client";

/** The account's address, and another one in its place: the link that is sent
 *  to the new address is what changes it. */
export function ChangeEmail({ email, mayChange }: { email: string | null; mayChange: boolean }) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await sharedAuthClient.changeEmail({
        newEmail: next.trim(),
        callbackURL: "/settings#you",
      });
      if (res.error) {
        // 403 carries Loki's own sentence (sign in again first).
        setError(
          (res.error.status === 403 && res.error.message) ||
            "That address could not be used. Check it and try again.",
        );
        return;
      }
      setSentTo(next.trim());
      setOpen(false);
      setNext("");
    } catch {
      setError("No connection. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-text-primary">Email</h3>
      <div className="flex min-h-11 flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 break-all text-sm text-text-secondary">
          {email ?? "No email yet"}
        </span>
        {mayChange && !open && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => {
              setOpen(true);
              setSentTo(null);
            }}
          >
            {email ? "Change" : "Add"}
          </button>
        )}
      </div>
      {open && (
        <form onSubmit={(e) => void ask(e)} className="space-y-3">
          <input
            type="email"
            required
            autoFocus
            autoComplete="email"
            aria-label="New email"
            placeholder="New email"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className="ui-input"
          />
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || !next.trim()}
              className="ui-btn-primary min-h-11"
            >
              {busy && <Loader2 className="ui-spinner-xs" />}
              Send the link
            </button>
            <button
              type="button"
              className="ui-btn-ghost min-h-11"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {sentTo && (
        <p className="text-sm text-text-secondary" role="status">
          If {sentTo} can be used, a link is on its way there. Your email changes when you open it.
        </p>
      )}
    </div>
  );
}
