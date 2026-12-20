"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { suggestLokiScreens } from "@/config/screen-registry";
import {
  readModelTier,
  readScreenSuggestions,
  type LokiScreenSuggestion,
} from "@/lib/loki/turn-enrichment";
import { BrowserPermissionCard } from "./BrowserPermissionCard";

/**
 * Proactive turn enhancements rendered beneath chat answers:
 *  1. Inline BrowserPermissionCard (1-click per-domain permission approval in Desktop)
 *  2. Proactive 1-click Screen Suggestion Cards (on the latest assistant turn)
 *  3. Subtle Model Escalation bar when a small/fast model answered
 */
export function ChatTurnEnhancements({
  content,
  meta,
  onRetry,
}: {
  content: string;
  meta?: Record<string, unknown> | null;
  /** Present only on the latest assistant turn in the thread. */
  onRetry?: () => void;
}) {
  const pathname = usePathname();
  const isLatest = Boolean(onRetry);

  const serverSuggestions = readScreenSuggestions(meta);
  const suggestions: LokiScreenSuggestion[] =
    serverSuggestions.length > 0
      ? serverSuggestions
      : isLatest
        ? suggestLokiScreens(content, pathname, 2).map((s) => ({
            id: s.id,
            label: s.label,
            href: s.href,
            reason: s.whenToUse,
          }))
        : [];

  const filteredSuggestions = suggestions.filter((s) => !pathname || s.href !== pathname);
  const tier = readModelTier(meta);
  const showEscalation = isLatest && tier === "small";

  return (
    <>
      <BrowserPermissionCard content={content} meta={meta} onRetry={onRetry} />

      {isLatest && filteredSuggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Suggested screens">
          {filteredSuggestions.map((s) => (
            <Link
              key={s.id}
              href={s.href}
              className="inline-flex max-w-full items-center gap-2 rounded-lg border border-accent-primary/35 bg-accent-primary/10 px-2.5 py-1.5 text-start text-xs text-text-primary transition hover:bg-accent-primary/15"
            >
              <span className="min-w-0">
                <span className="block font-medium">{s.label}</span>
                <span className="block truncate text-xs text-text-secondary">{s.reason}</span>
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 shrink-0 text-accent-primary"
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      )}

      {showEscalation && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
          <span>Answered with a fast model.</span>
          <Link href="/models" className="font-medium text-accent-primary hover:underline">
            Switch to Frontier ↗
          </Link>
        </div>
      )}
    </>
  );
}
