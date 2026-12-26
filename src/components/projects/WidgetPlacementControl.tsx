"use client";

import { Segmented } from "@/components/ui/segmented";
import {
  placementForSide,
  widgetSide,
  type WidgetPlacement,
  type WidgetSide,
} from "@/config/widget-placement";

const SIDES: { id: WidgetSide; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];

/**
 * Which edge of the live site the feedback tab sits on, changed here without
 * touching the site's code. One choice, saved when it is made.
 */
export function WidgetPlacementControl({
  value,
  onSave,
  busy,
}: {
  value: unknown;
  onSave: (placement: WidgetPlacement) => Promise<void> | void;
  busy?: boolean;
}) {
  const side = widgetSide(value);
  return (
    <div className="w-full space-y-2" aria-busy={busy || undefined}>
      <span className="ui-micro-label">Side of the page</span>
      <Segmented
        label="Side of the page"
        options={SIDES}
        value={side}
        onChange={(next) => {
          if (!busy && next !== side) void onSave(placementForSide(next as WidgetSide));
        }}
      />
      <p className="text-micro text-text-muted">
        The feedback tab sits in the middle of this edge, on every page. Anyone can drag it to
        another place for themselves. A change here is live within about a minute.
      </p>
    </div>
  );
}
