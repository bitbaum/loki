"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/** One line to run somewhere else, with a button that copies it. */
export function CopyLine({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // Refused or missing: the line stays readable and can be selected.
    await navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => undefined,
    );
  };
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <code className="min-w-0 flex-1 break-words rounded-lg bg-surface-base px-3 py-2 font-mono text-xs text-text-primary">
        {text}
      </code>
      <button
        type="button"
        className="ui-icon-action min-h-11 min-w-11 shrink-0"
        aria-label={copied ? "Copied" : label}
        onClick={() => void copy()}
      >
        {copied ? (
          <Check className="h-4 w-4 text-status-positive" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
