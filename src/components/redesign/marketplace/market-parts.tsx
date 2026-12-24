"use client";

import Link from "next/link";
import { statusWords } from "@/lib/api/fetch";
import { RULES_PATH } from "@/lib/compute/market";

/** Null when it went through, or the sentence that says why not. */
export async function sendMarket(request: Promise<Response>): Promise<string | null> {
  const res = await request.catch(() => null);
  if (!res) return "That did not reach Loki. Check your connection and try again.";
  if (res.ok) return null;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? statusWords(res.status);
}

/** Asked once for each side; the agreement and its version are kept. */
export function RulesAgreement({
  agreed,
  onChange,
}: {
  agreed: boolean;
  onChange: (agreed: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm text-text-secondary">
      <input type="checkbox" checked={agreed} onChange={(e) => onChange(e.target.checked)} />
      <span>
        I have read the{" "}
        <Link href={RULES_PATH} target="_blank" className="underline">
          marketplace rules
        </Link>{" "}
        and agree to them.
      </span>
    </label>
  );
}

export function RulesLine() {
  return (
    <p className="text-sm text-text-tertiary">
      Loki never holds or moves money, and does not guarantee for either side.{" "}
      <Link href={RULES_PATH} className="underline">
        Marketplace rules
      </Link>
    </p>
  );
}

export function MarketError({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <p className="text-sm text-status-warning" role="alert">
      {children}
    </p>
  );
}
