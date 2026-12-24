"use client";

import { useCallback, useEffect, useState } from "react";
import { ItemOrder } from "@/components/prd/PrdOwnChanges";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { List, ListRow } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { useInbox } from "@/hooks/use-inbox-count";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { useStatus } from "@/hooks/use-status";
import { getJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import { controlView, type DoneItem } from "@/lib/live-check/control";
import type { LiveCheck } from "@/lib/live-check/rules";
import type { PrdLoadResult } from "@/lib/prd/load";
import type { PrdPageData } from "@/lib/prd/page-data";
import { workName, workNow, type WorkEntry } from "@/lib/status/work-now";
import { LiveProof } from "./LiveProof";

const REFRESH_MS = 60_000;
const NEXT_SHOWN = 10;

type Read = { plan: PrdPageData | null; checks: LiveCheck[]; state: "reading" | "read" | "failed" };

/** Everything about a project's build, on one screen (R55). */
export function ControlView({ projectId, keys }: { projectId: string; keys: string[] }) {
  const timeZone = useSessionTimeZone();
  const { status } = useStatus();
  const { inbox } = useInbox();
  const [read, setRead] = useState<Read>({ plan: null, checks: [], state: "reading" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [allNext, setAllNext] = useState(false);

  const refresh = useCallback(async () => {
    const base = `/api/v1/projects/${projectId}/prd`;
    try {
      const { prd } = await getJson<{ prd: PrdLoadResult }>(base);
      if (prd.state !== "ready") return setRead({ plan: null, checks: [], state: "read" });
      const { checks } = await getJson<{ checks: LiveCheck[] }>(
        `${base}/live?slug=${encodeURIComponent(prd.data.slug)}`,
      );
      setRead({ plan: prd.data, checks, state: "read" });
    } catch {
      // What was read before stays; only a first read that fails is said.
      setRead((had) => (had.plan ? had : { ...had, state: "failed" }));
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const { plan, checks } = read;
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
        {read.state === "reading" && (
          <p className="text-sm text-text-secondary">Reading the plan.</p>
        )}
        {read.state === "failed" && (
          <p className="ui-error">
            The plan could not be read.{" "}
            <button type="button" className="underline" onClick={() => void refresh()}>
              Try again
            </button>
          </p>
        )}
        {read.state === "read" && next.length === 0 && (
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
          <LiveProof
            projectId={projectId}
            slug={plan.slug}
            done={open}
            onChecked={() => void refresh()}
          />
        </DetailSheet>
      )}
      {plan && !open && openNext && (
        <DetailSheet title={openNext.title} onClose={() => setOpenId(null)}>
          <ItemOrder
            projectId={projectId}
            slug={plan.slug}
            entry={openNext}
            onChanged={() => void refresh()}
          />
        </DetailSheet>
      )}
    </div>
  );
}

/** Its newest look failed. */
const isDown = (d: DoneItem) => d.checks[0]?.ok === false;
