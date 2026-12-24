"use client";

import { useState } from "react";
import { ItemOrder } from "@/components/prd/PrdOwnChanges";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { List, ListRow } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { useInbox } from "@/hooks/use-inbox-count";
import { usePoll } from "@/hooks/use-poll";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { useStatus } from "@/hooks/use-status";
import { formatViewerDateTime } from "@/lib/dates";
import { controlView, type DoneItem } from "@/lib/live-check/control";
import type { LiveCheck } from "@/lib/live-check/rules";
import type { PrdLoadResult } from "@/lib/prd/load";
import { workName, workNow, type WorkEntry } from "@/lib/status/work-now";
import { LiveProof } from "./LiveProof";

const REFRESH_MS = 60_000;
const NEXT_SHOWN = 10;

/** Everything about a project's build, on one screen (R55). */
export function ControlView({ projectId, keys }: { projectId: string; keys: string[] }) {
  const timeZone = useSessionTimeZone();
  const { status } = useStatus();
  const { inbox } = useInbox();
  const [openId, setOpenId] = useState<string | null>(null);
  const [allNext, setAllNext] = useState(false);

  const base = `/api/v1/projects/${projectId}/prd`;
  const prd = usePoll<{ prd: PrdLoadResult }>(base, REFRESH_MS);
  const plan = prd.data?.prd.state === "ready" ? prd.data.prd.data : null;
  const live = usePoll<{ checks: LiveCheck[] }>(
    plan ? `${base}/live?slug=${encodeURIComponent(plan.slug)}` : null,
    REFRESH_MS,
  );
  const checks = live.data?.checks ?? [];
  // What was read before stays; only a first read that fails is said.
  const failed = Boolean((prd.error && !prd.data) || (plan && live.error && !live.data));
  const isRead = Boolean(prd.data && (!plan || live.data));
  const refresh = () => {
    prd.refetch();
    live.refetch();
  };

  const view = controlView({
    keys,
    work: workNow(status),
    inbox: inbox ? [...inbox.recent.flatMap((g) => g.rows), ...inbox.older] : [],
    plan,
    checks,
  });
  const next = allNext ? view.next : view.next.slice(0, NEXT_SHOWN);
  const open = [...view.broken, ...view.done].find((d) => d.item.id === openId) ?? null;
  const openNext = view.next.find((e) => e.id === openId) ?? null;

  const work = (e: WorkEntry) => (
    <ListRow
      key={e.id}
      title={workName(e)}
      secondary={[e.line, e.aiTool, e.machine].filter(Boolean).join(" · ")}
      href={e.href}
      chevron
    />
  );
  const item = (d: DoneItem) => (
    <ListRow
      key={d.item.id}
      title={d.item.title}
      secondary={d.item.reason}
      status={d.item.status === "live" ? "positive" : isDown(d) ? "negative" : undefined}
      trailing={
        d.item.pullRequest?.mergedAt && formatViewerDateTime(d.item.pullRequest.mergedAt, timeZone)
      }
      onClick={() => setOpenId(d.item.id)}
      chevron
    />
  );

  return (
    <div className="flex flex-col gap-8">
      <section>
        <SectionHeading title="Being built now" />
        {view.now.length > 0 ? (
          <List aria-label="Being built now">{view.now.map(work)}</List>
        ) : (
          <p className="text-sm text-text-secondary">Nothing is being built right now.</p>
        )}
      </section>
      {view.waiting.length > 0 && (
        <section>
          <SectionHeading title="Waiting for you" />
          <List aria-label="Waiting for you">
            {view.waiting.map((i) => (
              <ListRow key={i.id} title={i.text} secondary={i.action} href={i.href} chevron />
            ))}
          </List>
        </section>
      )}
      {(view.stuck.length > 0 || view.broken.length > 0) && (
        <section>
          <SectionHeading title="Stuck or broken" />
          <List aria-label="Stuck or broken">
            {view.stuck.map(work)}
            {view.broken.map(item)}
          </List>
        </section>
      )}
      <section>
        <SectionHeading title="Next" />
        {!isRead && !failed && <p className="text-sm text-text-secondary">Reading the plan.</p>}
        {failed && (
          <p className="ui-error">
            The plan could not be read.{" "}
            <button type="button" className="underline" onClick={refresh}>
              Try again
            </button>
          </p>
        )}
        {isRead && next.length === 0 && (
          <p className="text-sm text-text-secondary">
            {plan
              ? "Nothing is left to build in this plan."
              : "This project has no plan Loki can read yet. Make one on the project's page."}
          </p>
        )}
        {next.length > 0 && (
          <List aria-label="Next">
            {next.map((e) => (
              <ListRow
                key={e.id}
                title={e.title}
                secondary={e.reason}
                onClick={() => setOpenId(e.id)}
                chevron
              />
            ))}
          </List>
        )}
        {view.next.length > NEXT_SHOWN && !allNext && (
          <button
            type="button"
            className="ui-btn-secondary mt-3 min-h-11"
            onClick={() => setAllNext(true)}
          >
            Show all {view.next.length}
          </button>
        )}
      </section>
      {view.done.length > 0 && (
        <section>
          <SectionHeading title="Done" />
          <List aria-label="Done">{view.done.map(item)}</List>
        </section>
      )}
      {plan && open && (
        <DetailSheet title={open.item.title} onClose={() => setOpenId(null)}>
          <LiveProof projectId={projectId} slug={plan.slug} done={open} onChecked={refresh} />
        </DetailSheet>
      )}
      {plan && !open && openNext && (
        <DetailSheet title={openNext.title} onClose={() => setOpenId(null)}>
          <ItemOrder projectId={projectId} slug={plan.slug} entry={openNext} onChanged={refresh} />
        </DetailSheet>
      )}
    </div>
  );
}

/** Its newest look failed. */
const isDown = (d: DoneItem) => d.checks[0]?.ok === false;
