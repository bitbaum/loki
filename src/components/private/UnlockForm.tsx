"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import type { PrivateArea } from "@/lib/private-areas";
import { PrivateAreaList } from "./PrivateAreaList";
import { PIN_MAX_DIGITS } from "@/lib/constants/auth";

/**
 * The one PIN form. /unlock renders it with the list of what it opens; the
 * gate on each private page (PrivatePinGate) renders it with that page's own
 * name and no list. There used to be two forms that looked different for the
 * same task.
 */
export function UnlockForm({
  next,
  areas = [],
  heading = "Enter your PIN",
  lede = "Your personal pages stay open for 30 minutes after it. Projects, Inbox and Compute never need it.",
}: {
  next: string;
  areas?: PrivateArea[];
  heading?: string;
  lede?: string;
}) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pin) return;
    setLoading(true);
    setError(null);
    try {
      const res = await postJson("/api/auth/pin", { pin });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (data.ok) {
        router.replace(next);
        router.refresh();
        return;
      }
      setError(data.error ?? "Incorrect PIN");
      setPin("");
      inputRef.current?.focus();
    } catch {
      setError("Could not reach Loki. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={areas.length > 0 ? "ui-pcols" : undefined}>
      <div className="ui-pin">
        <h2 className="text-lg font-semibold text-text-primary">{heading}</h2>
        <p className="mt-1 text-sm text-text-secondary">{lede}</p>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]*"
            maxLength={PIN_MAX_DIGITS}
            placeholder="PIN"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            disabled={loading}
            className="ui-input ui-pin-input w-full text-center text-2xl"
            aria-label="Private zone PIN"
          />
          {error && <p className="ui-error">{error}</p>}
          <button
            type="submit"
            disabled={loading || pin.length === 0}
            className="ui-btn-primary w-full"
          >
            <Lock className="h-4 w-4" />
            {loading ? "Unlocking…" : "Unlock"}
          </button>
          {/* Say the consequence on the screen that depends on it. Both the
              change and the remove paths require the CURRENT PIN — deliberately,
              so a hijacked session cannot swap it — and no reset flow exists.
              Without this line the page implied a door that is not there. */}
          <p className="text-xs text-text-tertiary">
            Forgotten it? There is no automatic reset — your personal pages stay locked until the
            PIN is entered.{" "}
            <Link
              href="/support"
              className="ui-tap inline-flex items-center underline underline-offset-2 hover:text-text-secondary"
            >
              Get help
            </Link>
            .
          </p>
        </form>
      </div>

      {areas.length > 0 && <PrivateAreaList title="What opens" areas={areas} />}
    </div>
  );
}
