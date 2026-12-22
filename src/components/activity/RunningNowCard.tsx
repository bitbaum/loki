import type { ActivityEvent } from "@/lib/activity-events";
import { Section } from "@/components/ui/section-heading";
import { List, ListRow } from "@/components/ui/list-row";
import { titleFor, type ProjectNames } from "./activity-shared";
import { plainLine, watchHref } from "./activity-words";
import { CancelRunButton } from "./CancelRunButton";

/** "4 min" / "1h 5m" — minutes only: a seconds count reads as jitter. */
export function runningFor(sinceIso: string, now: Date): string {
  const minutes = Math.max(1, Math.round((now.getTime() - Date.parse(sinceIso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/**
 * What is running right now, first, with a live dot and how long it has
 * been at it; each row opens the run on Watch. Asked for on 2026-11-12: "I
 * would like to know if anything is actively running, and I would like to
 * watch it". Running was a choice halfway down the page, grey, mixed in with
 * failures — and claimed 23 runs on a builder that runs 8. A run that has gone
 * quiet is not here: it reads "Stopped answering" (lib/activity-events).
 *
 * Renders nothing when nothing runs.
 */
export function RunningNowCard({
  events,
  names,
  now,
}: {
  events: ActivityEvent[];
  names: ProjectNames;
  now: Date;
}) {
  const running = events.filter((e) => e.outcome === "running");
  const quiet = events.filter((e) => e.outcome === "silent");
  const queued = events.filter((e) => e.outcome === "queued");
  if (running.length === 0 && quiet.length === 0 && queued.length === 0) return null;
  // A run no computer has started is never under "Running" (R73).
  const title =
    queued.length === 0
      ? "Running now"
      : running.length + quiet.length === 0
        ? "Waiting to start"
        : "Running and waiting to start";
  const cancel = (event: ActivityEvent) =>
    event.runId ? (
      <CancelRunButton
        runId={event.runId}
        what={`the run on ${titleFor(names, event.projectKey)}`}
        running={event.outcome !== "queued"}
      />
    ) : undefined;
  return (
    <Section title={title}>
      <List aria-label={title}>
        {running.map((event) => {
          const what = plainLine(event.ask?.preview ?? "") || event.intentLabel;
          return (
            <ListRow
              key={event.id}
              href={watchHref(event, names)}
              status="positive"
              title={titleFor(names, event.projectKey)}
              secondary={`Working for ${runningFor(event.occurredAt, now)} · ${what}`}
              menu={cancel(event)}
            />
          );
        })}
        {quiet.map((event) => {
          const what = plainLine(event.ask?.preview ?? "") || event.intentLabel;
          return (
            <ListRow
              key={event.id}
              href={watchHref(event, names)}
              status="warning"
              title={titleFor(names, event.projectKey)}
              secondary={`Stopped answering · ${what}`}
              menu={cancel(event)}
            />
          );
        })}
        {queued.map((event) => {
          const what = plainLine(event.ask?.preview ?? "") || event.intentLabel;
          return (
            <ListRow
              key={event.id}
              href={watchHref(event, names)}
              title={titleFor(names, event.projectKey)}
              secondary={`Queued: ${event.waitingFor ?? "waiting for a computer"} · ${what}`}
              menu={cancel(event)}
            />
          );
        })}
      </List>
    </Section>
  );
}
