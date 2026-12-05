"use client";

import { Clock } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import type { HomeQueuedCard } from "@/lib/home-notices";

/**
 * Home's one calm card for work saved for Loki to start: the status model's
 * label and line (lib/execution-status, through lib/home-notices), and which
 * projects it is about. Not a failure, not a "needs you" row, and nothing to
 * press — the person does not have to do anything, and the card says so.
 */
export function HomeQueued({ card }: { card: HomeQueuedCard | null }) {
  if (!card) return null;
  return (
    <List aria-label={card.title}>
      <ListRow
        className="ui-home-queued"
        icon={Clock}
        title={`${card.title} · ${card.projects.join(", ")}`}
        secondary={card.line}
      />
    </List>
  );
}
