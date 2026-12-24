"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { NAV } from "@/config/navigation";
import { useFetch } from "@/hooks/use-fetch";
import { usePoll } from "@/hooks/use-poll";
import { useStatus } from "@/hooks/use-status";
import { shortTimeAgo } from "@/lib/dates";
import { INBOX_GROUPS } from "@/lib/inbox/list";
import type { LoadedInbox } from "@/lib/inbox/list-load";
import { nextAction } from "@/lib/loki/next-action";
import { prdLine, prdPercent, type ProjectProgress } from "@/lib/prd/progress";
import { projectTitle } from "@/lib/project-display";
import { workLine } from "@/lib/status/work-line";
import { workName, workNow, workWhere, type WorkState } from "@/lib/status/work-now";
import { List, ListRow } from "@/components/ui/list-row";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Section } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";

const RUNNING_SHOWN = 4;
const DECISIONS_SHOWN = 4;
const PROJECTS_SHOWN = 5;
const PROJECTS_SHOWN_PHONE = 2;
const GROUP_LABEL = Object.fromEntries(INBOX_GROUPS.map((g) => [g.id, g.label]));
const STATUS = {
  working: "positive",
  waiting: "warning",
  silent: "warning",
  queued: "neutral",
  idle: "neutral",
} as const satisfies Record<WorkState, string>;
/** The time of day where the reader is. */
const localClock = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * The person's work, on the first screen after sign-in (redesign PRD
 * R134-13.2): one next action, what runs now and on which machine, what needs
 * a decision, and how far each project's PRD is. Each part reads the same
 * source as the page it opens (the status, the Inbox's list, the PRD
 * tab), and a part that could not be read says so.
 */
export function StartToday({ dayLabel }: { dayLabel: string }) {
  const { status, loading: statusLoading } = useStatus();
  const inboxRead = usePoll<{ inbox: LoadedInbox }>("/api/v1/inbox", 60_000);
  const progress = useFetch<{ projects: ProjectProgress[]; total: number }>(
    "/api/v1/projects/progress",
    { timeoutMs: 20_000 },
  );

  const work = workNow(status);
  // What holds you up first, then what works, then what waits its turn.
  const now = [...work.waiting, ...work.silent, ...work.working, ...work.queued];
  const inbox = inboxRead.data?.inbox;
  const decisions = inbox ? [...inbox.recent.flatMap((g) => g.rows), ...inbox.older] : [];
  const projects = progress.data?.projects ?? null;
  const asking = [...work.waiting, ...work.silent].find((e) => e.tab !== null);
  // Said only once everything ahead of it in the order has been read, so it
  // does not change under the reader's finger.
  const next =
    (statusLoading && !status) || (inboxRead.loading && !inbox)
      ? null
      : nextAction({
          asking: asking
            ? {
                project: asking.project,
                name: asking.title ?? asking.project,
                state: asking.line,
                href: asking.href,
              }
            : null,
          decision: decisions[0] ?? null,
          projects,
        });

  return (
    <div className="ui-home-today">
      <div className="ui-home-next" aria-busy={next ? undefined : true}>
        {next && (
          <>
            <div className="min-w-0">
              <p className="ui-home-next-label">Next</p>
              <p className="ui-home-next-title">{next.title}</p>
              <p className="ui-home-next-why">{next.why}</p>
            </div>
            <Link href={next.href} className="ui-home-next-go">
              {next.label}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </>
        )}
      </div>

      <div className="ui-home-parts">
        <Section
          title="Your projects"
          link={{ href: NAV.projects.href, label: "All projects" }}
          className="ui-home-all order-first lg:order-last"
        >
          {!projects ? (
            <p className="ui-home-none" role={progress.loading ? undefined : "alert"}>
              {progress.loading
                ? "Reading your PRDs…"
                : "Your projects could not be read just now."}
            </p>
          ) : projects.length === 0 ? (
            <p className="ui-home-none">
              No project yet.{" "}
              <Link href={`${NAV.projects.href}?new=1`} className="ui-section-link">
                Start one
              </Link>
            </p>
          ) : (
            <List aria-label="Your projects">
              {projects.slice(0, PROJECTS_SHOWN).map((p, i) => (
                <ListRow
                  key={p.id}
                  href={`${NAV.projects.href}/${p.id}${p.prd === "unread" ? "" : "#prd"}`}
                  title={projectTitle({ name: p.name })}
                  secondary={prdLine(p.prd)}
                  trailing={
                    typeof p.prd === "object" ? (
                      <span className="ui-home-progress">
                        <ProgressBar value={prdPercent(p.prd)} className="ui-home-progress-bar" />
                        {prdPercent(p.prd)}%
                      </span>
                    ) : undefined
                  }
                  chevron
                  className={i >= PROJECTS_SHOWN_PHONE ? "max-lg:hidden" : undefined}
                />
              ))}
            </List>
          )}
          {projects && projects.length > PROJECTS_SHOWN && (
            <p className="ui-home-none">{projects.length - PROJECTS_SHOWN} more in Projects.</p>
          )}
        </Section>

        <Section title="Right now" link={{ href: NAV.terminal.href, label: "Terminal" }}>
          {work.working.length === 0 && (
            <p className="ui-home-none" role={status || statusLoading ? undefined : "alert"}>
              {status
                ? workLine(status, localClock).sentence
                : statusLoading
                  ? "Looking at your sessions…"
                  : "Your sessions could not be read just now."}
            </p>
          )}
          {now.length > 0 && (
            <List aria-label="Right now">
              {now.slice(0, RUNNING_SHOWN).map((e) => (
                <ListRow
                  key={e.id}
                  href={e.tab === null ? undefined : e.href}
                  title={workName(e)}
                  status={STATUS[e.state]}
                  secondary={[e.line, workWhere(e)].filter(Boolean).join(" · ")}
                  trailing={e.since ? shortTimeAgo(Date.parse(e.since)) : undefined}
                  chevron={e.tab !== null}
                />
              ))}
            </List>
          )}
          {now.length > RUNNING_SHOWN && (
            <p className="ui-home-none">{now.length - RUNNING_SHOWN} more in the Terminal.</p>
          )}
        </Section>

        <Section
          title={inbox ? `Needs you · ${inbox.total}` : "Needs you"}
          link={{ href: NAV.control.href, label: dayLabel }}
          right={inbox ? <WhereFrom of="needs-you" readAt={inboxRead.readAt} /> : undefined}
        >
          {decisions.length === 0 ? (
            <p className="ui-home-none" role={inbox || inboxRead.loading ? undefined : "alert"}>
              {inbox
                ? "Nothing needs you."
                : inboxRead.loading
                  ? "Looking at what needs you…"
                  : "The Inbox could not be read just now."}
            </p>
          ) : (
            <List aria-label="Needs you">
              {decisions.slice(0, DECISIONS_SHOWN).map((d) => (
                <ListRow
                  key={d.id}
                  href={d.href}
                  title={d.text}
                  status={d.group === "failed-runs" || d.urgent ? "negative" : "warning"}
                  secondary={`${d.who} · ${GROUP_LABEL[d.group]}`}
                  trailing={d.age}
                  chevron
                />
              ))}
            </List>
          )}
        </Section>
      </div>
    </div>
  );
}
