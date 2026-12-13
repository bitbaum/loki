"use client";

import { useRef } from "react";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { cn } from "@/lib/utils";

/** A column's width in px, kept on this device under `key`. */
export function useColumnWidth(key: string, initial: number) {
  return useLocalStorageState<number>(
    key,
    initial,
    (v) => String(Math.round(v)),
    (raw) => {
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? n : initial;
    },
  );
}

/**
 * The divider between two columns, to drag wider or narrower: the way a
 * coding agent's own app lets every pane be resized (G, 7 Dec 2026:
 * "the dividers… you can pull them… flexibility is something I really like").
 *
 * It sits in the gap beside the column it sizes: `side="start"` sizes the
 * column to its left, `side="end"` the column to its right. A pointer drags
 * it, arrow keys move it, a double-click puts it back. `max` may be a
 * function, so the room left to the others is measured at the moment of the
 * drag.
 */
export function ColumnResizer({
  label,
  side,
  width,
  onWidth,
  initial,
  min,
  max,
  className,
  style,
}: {
  /** What it resizes, for a screen reader: "Sessions", "Side pane". */
  label: string;
  side: "start" | "end";
  width: number;
  onWidth: (px: number) => void;
  initial: number;
  min: number;
  max: number | (() => number);
  className?: string;
  style?: React.CSSProperties;
}) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const top = () => Math.max(min, typeof max === "function" ? max() : max);
  const set = (px: number) => onWidth(Math.min(top(), Math.max(min, px)));
  const sign = side === "start" ? 1 : -1;

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize: ${label}`}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={Math.round(top())}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      className={cn("ui-col-resizer", className)}
      style={style}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w: width };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        set(drag.current.w + sign * (e.clientX - drag.current.x));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => set(initial)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft") set(width - sign * step);
        else if (e.key === "ArrowRight") set(width + sign * step);
        else if (e.key === "Home") set(min);
        else if (e.key === "End") set(top());
        else return;
        e.preventDefault();
      }}
    />
  );
}
