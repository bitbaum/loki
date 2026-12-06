"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { PIN_MAX_DIGITS, PIN_MIN_LENGTH } from "@/lib/constants/auth";

/**
 * Choose a PIN, in place, where the private zone would otherwise ask for one
 * (/unlock and each private page's gate). With no PIN set, every PIN-gated
 * action answers `pin-setup-required` (lib/private-zone.ts, Skif SRM-8); this
 * is the one step that opens it. Setting the PIN also unlocks this browser,
 * so the person lands where they were going.
 */
export function PinSetupForm({
  next,
  heading = "Choose a PIN for your private zone",
  lede = `Goals, people, money, habits and memory open with it. ${PIN_MIN_LENGTH} to ${PIN_MAX_DIGITS} digits.`,
}: {
  next: string;
  heading?: string;
  lede?: string;
}) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pin.length < PIN_MIN_LENGTH) {
      setError(`Use at least ${PIN_MIN_LENGTH} digits.`);
      return;
    }
    if (pin !== confirm) {
      setError("The two PINs don't match.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await postJson("/api/auth/pin/setup", { newPin: pin });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        setError(data.error ?? "Couldn't set the PIN.");
        return;
      }
      router.replace(next);
      router.refresh();
    } catch {
      setError("Could not reach Loki. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const field = (
    value: string,
    onChange: (v: string) => void,
    label: string,
    ref?: React.Ref<HTMLInputElement>,
  ) => (
    <input
      ref={ref}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      pattern="[0-9]*"
      maxLength={PIN_MAX_DIGITS}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      disabled={loading}
      className="ui-input ui-pin-input w-full text-center text-2xl"
      aria-label={label}
    />
  );

  return (
    <div className="ui-settings-section">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" />
        <div>
          <h2 className="text-lg font-semibold text-text-primary">{heading}</h2>
          <p className="mt-1 text-sm text-text-tertiary">{lede}</p>
        </div>
      </div>
      <form onSubmit={submit} className="space-y-4">
        {field(pin, setPin, "New PIN", inputRef)}
        {field(confirm, setConfirm, "Same PIN again")}
        {error && <p className="ui-error">{error}</p>}
        <button
          type="submit"
          disabled={loading || pin.length === 0 || confirm.length === 0}
          className="ui-btn-primary w-full"
        >
          <KeyRound className="h-4 w-4" />
          {loading ? "Saving…" : "Save PIN and open"}
        </button>
        <p className="text-xs text-text-tertiary">
          Keep it somewhere safe: there is no automatic reset.
        </p>
      </form>
    </div>
  );
}
