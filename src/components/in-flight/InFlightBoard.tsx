"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Cloud,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Globe,
  Laptop,
  RefreshCw,
  Server,
} from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { FetchErrorState } from "@/components/ui/fetch-error-state";
import { postJson } from "@/lib/api/fetch";
import {
  LANES,
  LANE_OWNER,
  type FlightItem,
  type InFlight,
  type Insight,
  type InsightAction,
  type Lane,
  type MachineInput,
} from "@/lib/in-flight/model";
import { GLOSSARY, LANE_COPY, LANE_STEP, REASON_COPY, STEPS } from "./in-flight-copy";

const POLL_MS = 2 * 60_000;
const STALE_AFTER_MS = 60_000;
const FOLLOW_UP_MS = 12_000;

/**
 * One screen for everything between "written" and "live": the sentence that
 * says where things stand, the one move that unblocks the most, six lanes in
 * the order a change travels, and the machines involved.
 *
 * Polls only while the tab is visible — the server caches per person, but a
 * hidden tab asking every two minutes is still a GitHub read nobody sees.
 */
export function InFlightBoard() {
  const [data, setData] = useState<InFlight | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lane, setLane] = useState<Lane | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [group, setGroup] = useState<Insight | null>(null);
  const [open, setOpen] = useState<FlightItem | null>(null);
  const [mobileLane, setMobileLane] = useState<Lane>("failed");
  const pickedMobileLane = useRef(false);
  const followUps = useRef(0);
  const loadRef = useRef<(() => Promise<void>) | null>(null);

  const load = useCallback(async (fresh = false) => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/in-flight${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
      setData(body as InFlight);
      setError(null);
      // A stale answer (served at once while the server re-reads) is followed
      // up shortly, so the fresh one replaces it without a click.
      const age = Date.now() - Date.parse((body as InFlight).generatedAt);
      if (!fresh && age > STALE_AFTER_MS && followUps.current < 3) {
        followUps.current++;
        setTimeout(() => void loadRef.current?.(), FOLLOW_UP_MS);
      } else if (age <= STALE_AFTER_MS) followUps.current = 0;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRef.current = () => load();
  }, [load]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
    const tick = () => {
      if (document.visibilityState === "visible") void load();
    };
    const t = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  // On a phone, open on the first lane that has something in it — most
  // urgent first — until the person picks one themselves.
  useEffect(() => {
    if (!data || pickedMobileLane.current) return;
    const first = (["failed", "you", "local", "merged", "ready", "waiting"] as Lane[]).find(
      (l) => data.counts[l] > 0,
    );
    if (first) setMobileLane(first); // eslint-disable-line react-hooks/set-state-in-effect
  }, [data]);

  const projects = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of data?.items ?? []) m.set(i.projectName, (m.get(i.projectName) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const visible = useMemo(() => {
    let xs = data?.items ?? [];
    if (project) xs = xs.filter((i) => i.projectName === project);
    if (group) {
      const ids = new Set(group.itemIds);
      xs = xs.filter((i) => ids.has(i.id));
    }
    return xs;
  }, [data, project, group]);

  if (!data) {
    return error ? (
      <FetchErrorState
        message="Couldn't read what is in flight"
        detail={error}
        onRetry={() => load(true)}
      />
    ) : (
      <BoardSkeleton />
    );
  }

  const act = (a: InsightAction, insight?: Insight) => {
    if (a.type === "filter") {
      setGroup(insight && insight.itemIds.length ? insight : null);
      setLane(a.lane);
      setMobileLane(a.lane);
      pickedMobileLane.current = true;
    }
  };

  const total = data.items.length;
  const [next, ...more] = data.insights;

  return (
    <div className="flex flex-col gap-6">
      <section className="ui-inflight-summary" aria-live="polite">
        <Summary data={data} />
        <button
          type="button"
          className="ui-btn-ghost ui-btn-xs inline-flex items-center gap-1.5 self-start"
          onClick={() => load(true)}
          disabled={refreshing}
          aria-label="Read everything again"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          {refreshing ? "Reading" : `As of ${timeOf(data.generatedAt)}`}
        </button>
      </section>

      {next && (
        <section className="flex flex-col gap-2" aria-label="What to do next">
          <InsightCard insight={next} primary onAct={act} />
          {more.length > 0 && (
            <div className="ui-inflight-insights">
              {more.slice(0, 4).map((i) => (
                <InsightCard key={i.id} insight={i} onAct={act} />
              ))}
            </div>
          )}
        </section>
      )}

      {total === 0 && data.gaps.length === 0 && (
        <p className="text-sm text-text-secondary">
          Nothing in flight. Everything you wrote is live.
        </p>
      )}

      {total > 0 && (
        <section className="flex flex-col gap-3" aria-label="Changes by where they are">
          <div
            className="ui-filter-chip-row ui-scroll-fade-right"
            role="toolbar"
            aria-label="Filter by project"
          >
            <button
              type="button"
              className={!project && !group ? "ui-chip-filter-active" : "ui-chip-filter"}
              onClick={() => {
                setProject(null);
                setGroup(null);
                setLane(null);
              }}
            >
              All <span className="ui-inflight-count">{total}</span>
            </button>
            {group && (
              <button
                type="button"
                className="ui-chip-filter-active"
                onClick={() => setGroup(null)}
              >
                {group.kind === "campaign" ? "One change, many repos" : "Shared cause"} ×
              </button>
            )}
            {projects.map(([name, n]) => (
              <button
                key={name}
                type="button"
                className={project === name ? "ui-chip-filter-active" : "ui-chip-filter"}
                onClick={() => setProject(project === name ? null : name)}
              >
                {name} <span className="ui-inflight-count">{n}</span>
              </button>
            ))}
          </div>

          {/* Phone: one lane at a time, picked from a scrollable row. */}
          <div
            className="ui-filter-chip-row ui-scroll-fade-right md:hidden"
            role="tablist"
            aria-label="Where the change is"
          >
            {LANES.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={mobileLane === l}
                className={mobileLane === l ? "ui-chip-filter-active" : "ui-chip-filter"}
                onClick={() => {
                  pickedMobileLane.current = true;
                  setMobileLane(l);
                }}
              >
                {LANE_COPY[l].name}{" "}
                <span className="ui-inflight-count">
                  {visible.filter((i) => i.lane === l).length}
                </span>
              </button>
            ))}
          </div>

          <div className="ui-inflight-lanes">
            {LANES.map((l) => (
              <LaneColumn
                key={l}
                lane={l}
                items={visible.filter((i) => i.lane === l)}
                highlighted={lane === l}
                hiddenOnPhone={mobileLane !== l}
                onOpen={setOpen}
              />
            ))}
          </div>
        </section>
      )}

      <Machines machines={data.machines} />

      {data.live.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Live and up to date">
          <h2 className="ui-section-heading">Live and up to date</h2>
          <div className="flex flex-wrap gap-1.5">
            {data.live.map((s) => (
              <a
                key={s.repo}
                className="ui-tag ui-tag-neutral"
                href={s.url ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="ui-dot ui-dot-positive" aria-hidden="true" />
                {s.projectName}
              </a>
            ))}
          </div>
        </section>
      )}

      {data.gaps.length > 0 && (
        <section className="flex flex-col gap-1.5" aria-label="What could not be seen">
          <h2 className="ui-section-heading">Not visible yet</h2>
          <ul className="flex flex-col gap-1">
            {data.gaps.map((g) => (
              <li key={g} className="text-sm text-text-tertiary">
                {g}
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="ui-inflight-glossary">
        <summary className="text-sm text-text-secondary">What the words mean</summary>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
          {GLOSSARY.map((g) => (
            <div key={g.term}>
              <dt className="text-sm font-medium text-text-primary">{g.term}</dt>
              <dd className="text-sm text-text-tertiary">{g.meaning}</dd>
            </div>
          ))}
        </dl>
      </details>

      {open && <ItemSheet item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Summary({ data }: { data: InFlight }) {
  const c = data.counts;
  const total = data.items.length;
  const projects = new Set(data.items.map((i) => i.projectName)).size;
  if (total === 0) {
    return <p className="ui-inflight-sentence">Nothing is between written and live.</p>;
  }
  const parts: React.ReactNode[] = [];
  if (c.failed)
    parts.push(
      <span key="f">
        <b className="ui-inflight-bad">{c.failed}</b> need an agent to fix them
      </span>,
    );
  if (c.you)
    parts.push(
      <span key="y">
        <b className="ui-inflight-you">{c.you}</b> wait on you
      </span>,
    );
  if (c.local)
    parts.push(
      <span key="l">
        <b className="ui-inflight-warn">{c.local}</b> exist only on a computer
      </span>,
    );
  if (c.waiting)
    parts.push(
      <span key="w">
        <b>{c.waiting}</b> wait for their check
      </span>,
    );
  if (c.ready)
    parts.push(
      <span key="r">
        <b>{c.ready}</b> are ready to merge
      </span>,
    );
  if (c.merged)
    parts.push(
      <span key="m">
        <b className="ui-inflight-warn">{c.merged}</b> sites run older code than main
      </span>,
    );
  return (
    <p className="ui-inflight-sentence">
      <b>{total}</b> {total === 1 ? "change is" : "changes are"} in flight across <b>{projects}</b>{" "}
      {projects === 1 ? "project" : "projects"}.{" "}
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && (i === parts.length - 1 ? " and " : ", ")}
          {p}
        </span>
      ))}
      .
    </p>
  );
}

function InsightCard({
  insight,
  primary,
  onAct,
}: {
  insight: Insight;
  primary?: boolean;
  onAct: (a: InsightAction, i: Insight) => void;
}) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const a = insight.action;

  const run = async () => {
    if (a.type !== "dispatch") return onAct(a, insight);
    setState("sending");
    const ok = await dispatch(a.projectId, a.kind, { pr: a.pr, branch: a.branch });
    setState(ok.ok ? "sent" : "error");
    setMessage(ok.message);
  };

  return (
    <article className={primary ? "ui-inflight-next" : "ui-inflight-insight"}>
      {primary && <p className="ui-micro-label">Next move</p>}
      <p
        className={
          primary
            ? "text-base font-semibold text-text-primary"
            : "text-sm font-medium text-text-primary"
        }
      >
        {insight.headline}
      </p>
      <p className="text-sm text-text-tertiary">{insight.because}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {a.type === "open" ? (
          <a
            className={primary ? "ui-btn-primary" : "ui-btn-secondary ui-btn-xs"}
            href={a.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {a.label}
          </a>
        ) : (
          <button
            type="button"
            className={
              primary
                ? "ui-btn-primary inline-flex items-center gap-1.5"
                : "ui-btn-secondary ui-btn-xs inline-flex items-center gap-1.5"
            }
            onClick={run}
            disabled={state === "sending" || state === "sent"}
          >
            {state === "sending" ? "Sending" : state === "sent" ? "Sent to the agent" : a.label}
            {state === "idle" && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        )}
        {a.type === "dispatch" && insight.itemIds.length > 0 && (
          <button
            type="button"
            className="ui-btn-ghost ui-btn-xs"
            onClick={() =>
              onAct(
                {
                  type: "filter",
                  lane: insight.kind === "unsaved" ? "local" : "failed",
                  label: "",
                },
                insight,
              )
            }
          >
            Show the {insight.itemIds.length}
          </button>
        )}
        {message && (
          <span className={state === "error" ? "ui-error-xs" : "text-xs text-text-tertiary"}>
            {message}
          </span>
        )}
      </div>
    </article>
  );
}

function LaneColumn({
  lane,
  items,
  highlighted,
  hiddenOnPhone,
  onOpen,
}: {
  lane: Lane;
  items: FlightItem[];
  highlighted: boolean;
  hiddenOnPhone: boolean;
  onOpen: (i: FlightItem) => void;
}) {
  const copy = LANE_COPY[lane];
  const owner = LANE_OWNER[lane];
  return (
    <section
      className={`ui-inflight-lane ${highlighted ? "ui-inflight-lane-on" : ""} ${hiddenOnPhone ? "max-md:hidden" : ""}`}
      aria-label={copy.name}
    >
      <header className="ui-inflight-lane-head">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-text-primary">{copy.name}</h2>
          <span className={`ui-inflight-lane-count ui-inflight-tone-${lane}`}>{items.length}</span>
        </div>
        <p className="text-xs text-text-tertiary">{copy.what}</p>
        <span className={`ui-tag ui-inflight-owner-${owner} mt-1 self-start`}>{copy.who}</span>
      </header>
      <ul className="ui-inflight-cards">
        {items.length === 0 && <li className="px-2 py-3 text-xs text-text-muted">Nothing here.</li>}
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" className="ui-inflight-card" onClick={() => onOpen(i)}>
              <span className="flex items-center justify-between gap-2">
                <span className="ui-micro-label truncate">
                  {i.projectName}
                  {cardReason(i)}
                </span>
                <span className="ui-micro-label shrink-0 tabular-nums">{trailing(i)}</span>
              </span>
              <span className="ui-inflight-card-title">{i.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The reason on a card only where the lane does not already say it. */
const SAYS_MORE: ReadonlySet<string> = new Set([
  "conflict",
  "checking",
  "retrying",
  "draft",
  "hold",
  "review_required",
  "changes_requested",
  "no_checks",
]);
function cardReason(i: FlightItem): string {
  return SAYS_MORE.has(i.reason) ? ` · ${REASON_COPY[i.reason]}` : "";
}

function trailing(i: FlightItem): string {
  if (i.kind === "branch") return `${i.count} commit${i.count === 1 ? "" : "s"}`;
  if (i.kind === "undeployed") return i.count === -1 ? "far behind" : `${i.count} behind`;
  return `#${i.number}${i.ageDays !== null ? ` · ${i.ageDays === 0 ? "today" : `${i.ageDays}d`}` : ""}`;
}

function ItemSheet({ item, onClose }: { item: FlightItem; onClose: () => void }) {
  const step = LANE_STEP[item.lane];
  const stuck = item.lane === "failed";
  const actions = itemActions(item);
  const [state, setState] = useState<Record<string, string>>({});

  return (
    <DetailSheet
      title={item.title}
      subtitle={`${item.projectName}${item.number ? ` · #${item.number}` : ""}${item.machine ? ` · ${item.machine}` : ""}`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <ol className="ui-inflight-path" aria-label="Where it is">
          {STEPS.map((s, k) => (
            <li
              key={s}
              className={
                k <= step
                  ? "ui-inflight-step-done"
                  : k === step + 1
                    ? stuck
                      ? "ui-inflight-step-stuck"
                      : "ui-inflight-step-next"
                    : "ui-inflight-step"
              }
              aria-current={k === step + 1 ? "step" : undefined}
            >
              {s}
            </li>
          ))}
        </ol>

        <div>
          <p className="ui-kicker">What is going on</p>
          <p className="mt-1 text-sm text-text-primary">{explain(item)}</p>
          {item.detail && <p className="mt-1 text-sm text-text-tertiary">“{item.detail}”</p>}
        </div>

        <div>
          <p className="ui-kicker">Whose move</p>
          <p className="mt-1 text-sm text-text-primary">{LANE_COPY[item.lane].who}</p>
        </div>

        {item.branch && (
          <div>
            <p className="ui-kicker">Branch</p>
            <p className="mt-1 break-all font-mono text-sm text-text-secondary">{item.branch}</p>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {actions.map((a, idx) =>
            a.href ? (
              <a
                key={a.label}
                href={a.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`${idx === 0 ? "ui-btn-primary" : "ui-btn-secondary"} inline-flex items-center justify-center gap-1.5`}
              >
                {a.label} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : (
              <button
                key={a.label}
                type="button"
                className={`${idx === 0 ? "ui-btn-primary" : "ui-btn-secondary"}`}
                disabled={Boolean(state[a.label]) && state[a.label] !== "error"}
                onClick={async () => {
                  if (!a.dispatch || !item.projectId) return;
                  setState((s) => ({ ...s, [a.label]: "sending" }));
                  const r = await dispatch(item.projectId, a.dispatch, {
                    pr: item.number,
                    branch: item.branch,
                  });
                  setState((s) => ({
                    ...s,
                    [a.label]: r.ok ? "sent" : "error",
                    [`${a.label}:msg`]: r.message,
                  }));
                }}
              >
                {state[a.label] === "sending"
                  ? "Sending"
                  : state[a.label] === "sent"
                    ? "Sent to the agent"
                    : a.label}
              </button>
            ),
          )}
          {actions.map((a) =>
            state[`${a.label}:msg`] ? (
              <p
                key={`${a.label}:m`}
                className={
                  state[a.label] === "error" ? "ui-error-xs" : "text-xs text-text-tertiary"
                }
              >
                {state[`${a.label}:msg`]}
              </p>
            ) : null,
          )}
          {!item.projectId && actions.some((a) => a.dispatch) && (
            <p className="text-xs text-text-tertiary">
              This repository is not linked to a Loki project, so no agent can be sent to it.
            </p>
          )}
        </div>
      </div>
    </DetailSheet>
  );
}

type ItemAction = {
  label: string;
  href?: string;
  dispatch?: "fix_pr" | "rebase_pr" | "push_branch";
};

function itemActions(i: FlightItem): ItemAction[] {
  const open = i.url
    ? [{ label: i.kind === "undeployed" ? "Open the site" : "Open on GitHub", href: i.url }]
    : [];
  const send = (label: string, kind: ItemAction["dispatch"]): ItemAction[] =>
    i.projectId ? [{ label, dispatch: kind }] : [];
  switch (i.reason) {
    case "unpushed":
      return send("Ask an agent to push it", "push_branch");
    case "check_failed":
      return [...send("Ask an agent to fix it", "fix_pr"), ...open];
    case "conflict":
      return [...send("Ask an agent to bring it up to date", "rebase_pr"), ...open];
    default:
      return open;
  }
}

function explain(i: FlightItem): string {
  switch (i.reason) {
    case "unpushed":
      return i.detail ?? "These commits were never uploaded, so only this computer has them.";
    case "not_checked":
      return "It is proposed, but the automatic check has not run on it yet. It runs one change at a time per project, so busy projects queue.";
    case "checking":
      return "The robot is building and testing it right now.";
    case "retrying":
      return "The check could not run (the machine was busy or offline) and will try again by itself.";
    case "check_failed":
      return "The automatic check failed, so it will not be merged. Often main moved underneath it rather than the change being wrong.";
    case "conflict":
      return "Newer work landed on the same lines. It has to be brought up to date before it can be merged.";
    case "draft":
      return "Marked as a draft: not finished, or waiting for a decision.";
    case "hold":
      return "Its title says to hold it. It waits for a person, not a machine.";
    case "review_required":
      return "The repository requires a person's approval before merging.";
    case "changes_requested":
      return "A reviewer asked for changes.";
    case "green":
      return "All checks passed. Merging it is the only step left before it can go live.";
    case "no_checks":
      return "This repository runs no automatic checks, so nothing stands in the way — and nothing tested it either.";
    case "behind_live":
      return i.detail ?? "Main has changes the site does not serve yet.";
  }
}

async function dispatch(
  projectId: string,
  kind: string,
  extra: { pr?: number; branch?: string },
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await postJson(`/api/projects/${projectId}/dispatch`, { kind, ...extra });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      mode?: string;
      blocked?: boolean;
    };
    if (!res.ok || !body.ok) return { ok: false, message: body.error ?? "Could not send it" };
    return {
      ok: true,
      message:
        body.mode === "queued"
          ? "Queued — it starts when a builder is free."
          : "An agent is on it. Its result shows up in Control.",
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not send it" };
  }
}

const MACHINE_ICON: Record<MachineInput["kind"], typeof Laptop> = {
  computer: Laptop,
  cloud: Cloud,
  forge: GitPullRequest,
  server: Globe,
};

function Machines({ machines }: { machines: MachineInput[] }) {
  if (!machines.length) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="The machines involved">
      <h2 className="ui-section-heading">The machines</h2>
      <ul className="ui-inflight-machines">
        {machines.map((m) => {
          const Icon = MACHINE_ICON[m.kind] ?? Server;
          return (
            <li key={m.id} className="ui-inflight-machine">
              <span className="flex items-center gap-2">
                <Icon className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
                <span className="truncate text-sm font-medium text-text-primary">{m.label}</span>
                <span
                  className={`ui-dot ${m.online ? "ui-dot-positive" : "ui-dot-neutral"} ml-auto`}
                  aria-hidden="true"
                />
              </span>
              <span className="text-xs text-text-tertiary">
                {m.online
                  ? (m.note ?? "Online")
                  : m.seenAt
                    ? `Offline · last seen ${ago(m.seenAt)}`
                    : (m.note ?? "Never seen")}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function BoardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Reading your repositories">
      <div className="ui-inflight-summary">
        <p className="ui-inflight-sentence text-text-tertiary">
          <GitBranch className="mr-2 inline h-4 w-4 animate-pulse" aria-hidden="true" />
          Reading your repositories, computers and sites…
        </p>
      </div>
      <div className="ui-inflight-lanes">
        {LANES.map((l) => (
          <div key={l} className="ui-inflight-lane max-md:hidden">
            <div className="ui-inflight-lane-head">
              <p className="text-sm font-semibold text-text-tertiary">{LANE_COPY[l].name}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function ago(iso: string): string {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
