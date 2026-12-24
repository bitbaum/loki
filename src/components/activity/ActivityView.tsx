import { listWatchdogEvents } from "@/db/queries/run-events";
import { listMachineMoves } from "@/db/queries/control-audit-events";
import { machineNamesFrom } from "@/lib/machine-name";
import { listLaunches, listTakeOvers } from "@/db/queries/waiting-starts";
import { systemLines } from "@/lib/activity-system-lines";
import { readStatus } from "@/lib/status/read";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import Link from "next/link";
import { Activity } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { FilterBar } from "@/components/ui/filter-bar";
import { workLine } from "@/lib/status/work-line";
import { EmptyState } from "@/components/ui/empty-state";
import { getActivitySnapshot, getProjectDigest, type DigestWindow } from "@/db/queries/digests";
import { getProjects } from "@/db/queries/projects";
import { eventNeedsAttention, normalizeActivityFilter } from "@/lib/activity-events";
import { activityHeadline, computeMomentum, summarizeActivity } from "@/lib/activity-summary";
import { timeAgo } from "@/lib/dates";
import { projectTitle } from "@/lib/project-display";
import { ActivityScope } from "./ActivityScope";
import { ActivityReport } from "./ActivityReport";
import { NeedsYouCard } from "./NeedsYouCard";
import { RunningNowCard } from "./RunningNowCard";
import { EventStream } from "./EventStream";
import { RANGE_LABEL, activityHref, titleFor, type ProjectNames } from "./activity-shared";

/**
 * /activity — what the fleet did, as a sentence and a list. Rebuilt to the
 * design reset (docs/development/design-reset-2026-10.md) from the owner's
 * phone, where the page opened with a bordered hero, a bar chart, four
 * coloured tiles, a red card of failures, a strip of project chips, a time
 * picker in its own card, a second row of count chips and a report card —
 * eight boxes before the first thing that happened.
 *
 * Now: one line of scope (time and project, each a menu), the answer as a
 * sentence, what is running now, what needs you as rows, then what happened
 * as rows under day headings. The page's one action is the written report.
 */
export async function ActivityView({
  userId,
  window,
  project,
  status,
  tool,
  machine,
}: {
  userId: string;
  window?: string;
  project?: string;
  status?: string;
  /** One AI tool's lines, one machine's, or both, in "What happened". */
  tool?: string;
  machine?: string;
}) {
  const [digest, snapshot, projects] = await Promise.all([
    getProjectDigest(userId, { window, projectKey: project }),
    getActivitySnapshot(userId),
    getProjects(userId).catch(() => []),
  ]);
  const filter = normalizeActivityFilter(status);
  const where = { tool: tool?.trim() || null, machine: machine?.trim() || null };
  const hasActivity = digest.events.length > 0;
  // Every project is named the way a person names it (projectTitle), and
  // its row opens that project's Watch page.
  const names: ProjectNames = {};
  for (const p of projects) names[p.name] = { title: projectTitle(p), id: p.id };
  const titleOf = (key: string) => titleFor(names, key);

  // From every row in the window, not the 60 the list shows (2026-11-12).
  const summary = summarizeActivity(digest.summaryEvents);
  const momentum = computeMomentum(
    digest.currentCount,
    digest.previousCount,
    `${RANGE_LABEL[digest.window].replace(/^the last /, "the ")} before`,
  );
  const attentionEvents = digest.summaryEvents.filter(eventNeedsAttention);
  const sinceMs = Date.parse(digest.since);
  const [watchdog, machineStatus, launches, moves] = await Promise.all([
    listWatchdogEvents(userId, new Date(sinceMs)).catch(() => []),
    readStatus(userId).catch(() => null),
    listLaunches(userId, new Date(sinceMs)).catch(() => []),
    listMachineMoves(userId, new Date(sinceMs)).catch(() => []),
  ]);
  const allNames = machineStatus?.names ?? machineNamesFrom(machineStatus?.machines);
  const machineNames = new Map((machineStatus?.machines ?? []).map((m) => [m.channel, m.name]));
  const takeOvers = await listTakeOvers(
    userId,
    new Date(sinceMs),
    (channel) =>
      machineNames.get(channel === "cloud" ? "cloud" : "local") ??
      (channel === "cloud" ? "Loki Cloud" : "a computer"),
  ).catch(() => []);
  const selfLines = systemLines({
    watchdog,
    machines: machineStatus?.machines ?? [],
    launches,
    moves,
    takeOvers,
    names: allNames,
    sinceMs,
  });
  const context = [
    summary.agentLabel ? `${summary.agentLabel} of agent time` : null,
    momentum.label,
  ].filter(Boolean);

  // Nothing in this window: say when there last was, and offer the window
  // that has it.
  const suggestion = hasActivity ? null : lookback(snapshot.latestPromptAt, digest.until);

  // What Loki did by itself: the watchdog's actions and a machine stopping a
  // session (redesign PRD 0A.2, 6.6). Shown also when the window holds no run
  // of the owner's own.
  const ownWork =
    selfLines.length > 0 ? (
      <Section title="What Loki did by itself">
        <div className="ui-activity-self">
          <List aria-label="What Loki did by itself">
            {selfLines.map((line) => (
              <ListRow
                key={line.id}
                href={line.href}
                status={line.tone === "warning" ? "negative" : undefined}
                title={line.text}
                trailing={timeAgo(Date.parse(line.at))}
              />
            ))}
          </List>
        </div>
      </Section>
    ) : null;
  const running = digest.events.some(
    (e) => e.outcome === "running" || e.outcome === "silent" || e.outcome === "queued",
  );
  const beside =
    running || (attentionEvents.length > 0 && filter !== "attention") || ownWork ? (
      <div className="ui-activity-beside">
        <RunningNowCard events={digest.events} names={names} now={new Date(digest.until)} />
        <NeedsYouCard
          filter={filter}
          events={attentionEvents}
          digestWindow={digest.window}
          projectKey={digest.projectKey}
          names={names}
        />
        {ownWork}
      </div>
    ) : null;

  return (
    <PageLayout
      title="Activity"
      kind="timeline"
      action={<ActivityReport window={digest.window} project={digest.projectKey} />}
    >
      <div className="flex flex-col gap-3">
        <FilterBar label="Activity filters">
          <ActivityScope
            window={digest.window}
            project={digest.projectKey}
            filter={filter}
            where={where}
            projects={digest.projects.map((p) => ({ key: p.key, title: titleOf(p.key) }))}
          />
        </FilterBar>
        <p className="ui-activity-lede">{workLine(machineStatus).sentence}</p>
        {hasActivity && (
          <div>
            <p className="ui-activity-lede">{activityHeadline(summary)}</p>
            {context.length > 0 && <p className="ui-activity-lede-sub">{context.join(" · ")}</p>}
          </div>
        )}
      </div>

      {hasActivity ? (
        <>
          {/* On a phone what runs and what needs you come first; on a computer
              they stand beside the table until a line is opened. */}
          {beside && <div className="ui-activity-first">{beside}</div>}
          <EventStream
            events={digest.events}
            filter={filter}
            where={where}
            digestWindow={digest.window}
            projectKey={digest.projectKey}
            names={names}
            machines={allNames}
            side={beside}
          />
          {digest.listCapped && (
            <p className="text-sm text-text-tertiary">Showing the latest {digest.events.length}.</p>
          )}
        </>
      ) : (
        <>
          {ownWork}
          <EmptyState
            icon={Activity}
            title={
              digest.projectKey
                ? `Nothing in ${titleOf(digest.projectKey)} in ${RANGE_LABEL[digest.window]}`
                : `Nothing happened in ${RANGE_LABEL[digest.window]}`
            }
            action={
              digest.projectKey ? (
                <Link href={activityHref({ window: digest.window })} className="ui-btn-secondary">
                  Show every project
                </Link>
              ) : suggestion && suggestion !== digest.window ? (
                <Link href={activityHref({ window: suggestion })} className="ui-btn-secondary">
                  Show {RANGE_LABEL[suggestion]}
                </Link>
              ) : undefined
            }
          />
        </>
      )}
    </PageLayout>
  );
}

/** The narrowest window that holds the last thing that happened. */
function lookback(latestAt: string | null, until: string): DigestWindow | null {
  if (!latestAt) return null;
  const hours = (Date.parse(until) - Date.parse(latestAt)) / 3_600_000;
  if (hours < 1) return "hour";
  if (hours < 24) return "day";
  if (hours < 24 * 7) return "week";
  if (hours < 24 * 30) return "month";
  return null;
}
