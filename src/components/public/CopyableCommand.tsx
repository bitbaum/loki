"use client";

import { Check, Copy } from "lucide-react";
import { useClipboard } from "@/hooks/use-clipboard";
import { FEEDBACK_MEDIUM_MS } from "@/lib/constants/timings";

/**
 * A line too long for the screen breaks between these, never inside one:
 * a quoted value, a one-letter flag with its value, or a word.
 */
const WORDS = /('[^']*'|-\w \S+|\S+)/;

/** A line for the terminal with its Copy button. `primary`: the one thing to press here. */
export function CopyableCommand({
  command,
  primary = false,
}: {
  command: string;
  primary?: boolean;
}) {
  const { copied, copy } = useClipboard(FEEDBACK_MEDIUM_MS);

  return (
    <div className="ui-public-download-command-row">
      <code>
        {command.split(WORDS).map((part, i) =>
          part.trim() ? (
            <span key={i} className="ui-command-word">
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </code>
      <button
        type="button"
        onClick={() => copy(command)}
        aria-label={copied ? "Copied" : "Copy command"}
        className={
          primary
            ? "ui-btn-primary min-h-11 shrink-0 gap-1.5 self-stretch sm:self-auto"
            : "ui-public-download-command-copy"
        }
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden />
        ) : (
          <Copy className="h-4 w-4" aria-hidden />
        )}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
