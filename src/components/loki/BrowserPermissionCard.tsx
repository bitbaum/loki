"use client";

import { useState } from "react";
import { RotateCw, Shield, ShieldAlert, ShieldCheck } from "lucide-react";
import type { DomainPermission } from "@/components/desktop/types";

const HOST_RE = /`?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]+)+)`?/gi;
const PERM_HINT_RE =
  /\b(?:browser permission|saved permission|permission block|blocked for agents|domain permission|approval prompt)\b/i;

/**
 * Extract a domain that needs an inline browser permission decision, either from
 * explicit turn metadata (`meta.browserPermissionRequest.domain`) or from an
 * assistant message explicitly referencing a saved browser permission block
 * (e.g. `platform.claude.com`).
 */
export function extractPermissionDomain(
  content: string,
  meta?: Record<string, unknown> | null,
): string | null {
  const req = meta?.browserPermissionRequest;
  if (req && typeof req === "object") {
    const domain = (req as Record<string, unknown>).domain;
    if (typeof domain === "string" && domain.trim()) return domain.trim().toLowerCase();
  }
  if (!PERM_HINT_RE.test(content)) return null;
  const matches = [...content.matchAll(HOST_RE)];
  for (const m of matches) {
    const candidate = (m[1] ?? "").toLowerCase();
    if (
      candidate &&
      candidate.includes(".") &&
      !candidate.endsWith(".ts") &&
      !candidate.endsWith(".tsx")
    ) {
      return candidate;
    }
  }
  return null;
}

const CHOICE_LABEL: Record<DomainPermission, string> = {
  "read-only": "Allow read-only",
  allow: "Always allow",
  block: "Keep blocked",
  ask: "Ask every time",
};

/**
 * Inline 1-click browser permission approval card inside chat turns.
 * Surpasses Codex's plain-text "Please change that saved permission for X"
 * by letting the operator update Loki Desktop's permission vault in one click
 * right inside the conversation.
 */
export function BrowserPermissionCard({
  content,
  meta,
  onRetry,
}: {
  content: string;
  meta?: Record<string, unknown> | null;
  onRetry?: () => void;
}) {
  const domain = extractPermissionDomain(content, meta);
  const [saved, setSaved] = useState<DomainPermission | null>(null);
  const [busy, setBusy] = useState(false);

  const hasDesktopVault =
    typeof window !== "undefined" && Boolean(window.fleetRunner?.browserPermissions);

  if (!domain || !hasDesktopVault) return null;

  const choose = async (perm: DomainPermission) => {
    if (busy) return;
    setBusy(true);
    try {
      await window.fleetRunner?.browserPermissions?.set(domain, perm);
      setSaved(perm);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mt-2 rounded-xl border border-border-default bg-surface-elevated p-3 text-xs"
      role="region"
      aria-label={`Browser permission for ${domain}`}
    >
      <div className="flex items-start gap-2">
        {saved === "allow" ? (
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-status-positive"
            aria-hidden="true"
          />
        ) : saved === "block" ? (
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-status-negative"
            aria-hidden="true"
          />
        ) : (
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium text-text-primary">
            Browser access for <span className="font-mono">{domain}</span>
          </p>
          {saved ? (
            <div className="flex flex-wrap items-center gap-2 text-text-secondary">
              <span>
                Saved rule: <strong className="text-text-primary">{CHOICE_LABEL[saved]}</strong>.
              </span>
              {onRetry && saved !== "block" && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="ui-btn-secondary min-h-7 gap-1 px-2 text-xs"
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  Retry turn
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose("read-only")}
                className="ui-btn-secondary min-h-7 px-2.5 text-xs"
              >
                Allow read-only
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose("allow")}
                className="ui-btn-primary min-h-7 px-2.5 text-xs"
              >
                Always allow
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose("block")}
                className="ui-btn-ghost min-h-7 px-2.5 text-xs"
              >
                Keep blocked
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
