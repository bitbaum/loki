"use client";

import { Clock } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { useFetch } from "@/hooks/use-fetch";
import {
  homeFailureNotices,
  homeQueuedCard,
  showsBuilderSetup,
  type HomeQueuedCard,
} from "@/lib/home-notices";

/**
 * Work saved for Loki to begin, from the status model: the saved runs (their own read: such
 * an account often has no project Home can list, so no run on the page says
 * it), plus a refusal that came back in the last minutes and has no run yet.
 * One card. While it shows, an account with no builder of its own is not told
 * to get one — and "isn't connected to its code yet" and the setup cards are
 * not shown beside it: they are the builder's business, and Loki is starting
 * this.
 */
export function useHomeQueued(
  data:
    | {
        failedCommands?: Parameters<typeof homeFailureNotices>[0] | null;
        cloudBuilderAllowed?: boolean | null;
      }
    | null
    | undefined,
  runnerNeverSeen: boolean,
): { queuedCard: HomeQueuedCard | null; builderSetup: boolean } {
  const queuedWork = useFetch<{ queued: { projectName: string }[] }>("/api/me/queued-work");
  const queuedCard = homeQueuedCard([
    ...(queuedWork.data?.queued ?? []).map((q) => q.projectName),
    ...homeFailureNotices(data?.failedCommands ?? []).queuedProjects,
  ]);
  const builderSetup = showsBuilderSetup({
    queuedForLoki: queuedCard !== null,
    cloudBuilderAllowed: data?.cloudBuilderAllowed,
    runnerNeverSeen,
  });
  return { queuedCard, builderSetup };
}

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
