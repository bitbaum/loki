"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * The short Earlier title, with the full task in a panel on hover, keyboard
 * focus and tap. The native title attribute is not enough: it never appears
 * on a phone, and a keyboard user cannot keep it open.
 */
export function SessionTitleTip({
  short,
  full,
  className,
  nested = false,
  onOpen,
}: {
  short: string;
  full: string;
  className: string;
  /** True when the title already sits inside a row button. */
  nested?: boolean;
  /** Opens the same session the row's Resume / Open button opens. */
  onOpen?: () => void;
}) {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const same = full === short;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (same && !onOpen) {
    return <span className={className}>{short}</span>;
  }

  if (same && onOpen) {
    return (
      <button type="button" className={className} onClick={onOpen}>
        {short}
      </button>
    );
  }

  return (
    <span
      ref={root}
      className="ui-term-title-tip"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {nested ? (
        <span
          className={className}
          tabIndex={0}
          aria-describedby={open ? id : undefined}
          onFocus={() => setOpen(true)}
          onBlur={(e) => {
            if (!root.current?.contains(e.relatedTarget as Node)) setOpen(false);
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (onOpen) onOpen();
            else setOpen(true);
          }}
        >
          {short}
        </span>
      ) : (
        <button
          type="button"
          className={className}
          aria-describedby={open ? id : undefined}
          aria-expanded={open}
          onFocus={() => setOpen(true)}
          onBlur={(e) => {
            if (!root.current?.contains(e.relatedTarget as Node)) setOpen(false);
          }}
          onClick={() => {
            if (onOpen) onOpen();
            else setOpen(true);
          }}
        >
          {short}
        </button>
      )}
      {open && (
        <span id={id} role="tooltip" className="ui-term-title-tip-panel">
          {full}
        </span>
      )}
    </span>
  );
}
