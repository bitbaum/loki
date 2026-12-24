/**
 * A project's build on one screen (R55): what is worked on, what comes next
 * and why, what waits for the person, what is stuck, and what is done with
 * its proof. Every part is sorted out of an answer another page already
 * shows, so this page cannot say something else. Pure.
 */
import type { InboxItem } from "@/lib/inbox/list";
import type { PrdPageData, PrdPageItem } from "@/lib/prd/page-data";
import type { QueueEntry } from "@/lib/prd/queue";
import { projectTitle } from "@/lib/project-display";
import { baseProjectKey } from "@/lib/run-tab";
import type { WorkEntry, WorkNow } from "@/lib/status/work-now";
import { withLiveCheck, type LiveCheck } from "./rules";

export type DoneItem = {
  item: PrdPageItem;
  /** Everything seen on the live site, newest first. */
  checks: LiveCheck[];
};

export type ControlView = {
  now: WorkEntry[];
  waiting: InboxItem[];
  stuck: WorkEntry[];
  /** Items that did not work when they were looked at. */
  broken: DoneItem[];
  next: QueueEntry[];
  done: DoneItem[];
};

const DONE = new Set(["built", "verified", "live"]);

export function controlView(input: {
  /** The names the project's sessions run under. */
  keys: string[];
  work: WorkNow;
  inbox: readonly InboxItem[];
  plan: PrdPageData | null;
  checks: readonly LiveCheck[];
}): ControlView {
  const keys = new Set(input.keys.map((k) => k.toLowerCase()));
  const names = new Set([
    ...keys,
    ...input.keys.map((k) => projectTitle({ name: k }).toLowerCase()),
  ]);
  const own = (e: WorkEntry) => e.projectKey !== null && keys.has(e.projectKey.toLowerCase());
  const tabIsOwn = (tab?: string) => !!tab && keys.has(baseProjectKey(tab).toLowerCase());

  const done: DoneItem[] = [];
  const broken: DoneItem[] = [];
  for (const item of input.plan?.phases.flatMap((p) => p.items) ?? []) {
    const checks = input.checks.filter((c) => c.item === item.id);
    const seen = withLiveCheck(item, checks);
    if (seen.brokenLive) broken.push({ item: seen, checks });
    else if (DONE.has(seen.status)) done.push({ item: seen, checks });
    else if (DONE.has(item.status)) broken.push({ item: seen, checks });
  }
  done.sort((a, b) =>
    (b.item.pullRequest?.mergedAt ?? "").localeCompare(a.item.pullRequest?.mergedAt ?? ""),
  );
  return {
    now: [...input.work.working, ...input.work.queued].filter(own),
    stuck: input.work.silent.filter(own),
    waiting: input.inbox.filter(
      (i) =>
        (!i.account && names.has(i.who.trim().toLowerCase())) ||
        tabIsOwn(i.session?.tab) ||
        tabIsOwn(i.stall?.tab),
    ),
    broken,
    next: input.plan?.queue ?? [],
    done,
  };
}
