"use client";

import { useState } from "react";
import { maskedCodeView } from "@/lib/masked-code";

/**
 * A code that is hidden until asked for: dots and "Show"; shown, it can be
 * selected or copied, and "Hide" puts the dots back. /approvals is a page
 * that is open while someone else may be looking at the screen, and the
 * preview's code stood on it in plain text (owner's QA, 2026-12-05).
 * The words and the masking rule are lib/masked-code.
 */
export function MaskedCode({ code, what = "code" }: { code: string; what?: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const view = maskedCodeView(code, shown, what);

  return (
    <span className="inline-flex flex-wrap items-center gap-2 align-middle">
      {/* Dots are not words: a screen reader hears that it is hidden instead. */}
      <code
        className={`ui-code-inline ${view.copyable ? "select-all" : "select-none"}`}
        aria-hidden={view.textLabel ? true : undefined}
      >
        {view.text}
      </code>
      {view.textLabel && <span className="sr-only">{view.textLabel}</span>}
      <button
        type="button"
        className="ui-btn-ghost ui-btn-sm"
        aria-pressed={shown}
        aria-label={view.buttonLabel}
        onClick={() => {
          setShown(!shown);
          setCopied(false);
        }}
      >
        {view.button}
      </button>
      {view.copyable && (
        <button
          type="button"
          className="ui-btn-ghost ui-btn-sm"
          aria-label={`Copy the ${what}`}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(code)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      )}
    </span>
  );
}
