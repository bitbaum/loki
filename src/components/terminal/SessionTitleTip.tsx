"use client";

import { useId, useState } from "react";

/** One tip at a time: a second would lie over the first and hide a row. */
const shownTip: { close: (() => void) | null } = { close: null };

function showOnly(set: (open: boolean) => void) {
  shownTip.close?.();
  shownTip.close = () => set(false);
  set(true);
}

/**
 * A session's short title, with the whole task in a panel over the list while
 * the pointer or the keyboard is on it. With `onOpen` the title is a button of
 * its own; without, it sits inside its row's button and a press is the row's.
 */
export function SessionTitleTip({
  short,
  full,
  className,
  onOpen,
}: {
  short: string;
  full: string;
  className: string;
  onOpen?: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const shown = open && full !== short;
  return (
    <span
      className="ui-term-title-tip"
      onMouseEnter={() => showOnly(setOpen)}
      onMouseLeave={() => setOpen(false)}
    >
      {onOpen ? (
        <button
          type="button"
          className={className}
          aria-describedby={shown ? id : undefined}
          // Opening the list puts the focus on its first title: only a person
          // moving with the keyboard asked to read it.
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && showOnly(setOpen)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          onClick={onOpen}
        >
          {short}
        </button>
      ) : (
        <span className={className}>{short}</span>
      )}
      {shown && (
        <span id={id} role="tooltip" className="ui-term-title-tip-panel">
          {full}
        </span>
      )}
    </span>
  );
}
