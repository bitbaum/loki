/**
 * What the top of a PRD says without a click (R50): what is being built, by
 * which session and whether it really works, and what is held and why. Every
 * running session is listed; the page used to name the first one only.
 * Pure: read from the page's items and the time the evidence was read.
 */
import { WORKING_WINDOW_MS } from "@/lib/status/model";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import { builtLine } from "./progress";
import type { PrdPageItem } from "./page-data";
import type { PrdSession } from "./status";

export type BuildingState = "working" | "stalled" | "disconnected" | "open";

export type BuildingNow = {
  id: string;
  title: string;
  state: BuildingState;
  /** "Shop checkout · Claude Code · opus · Loki Cloud". */
  who: string;
  /** When it last reported, ISO; null when it never did. */
  since: string | null;
  /** Its own terminal. */
  href: string;
  /** It was started from an older version than the PRD has now (R5.8). */
  startedFrom: string | null;
  /** Started from this page, so the whole build can be paused. */
  marked: boolean;
};

/** The session's own terminal, on the machine that holds it. */
export function sessionHref(s: Pick<PrdSession, "tab" | "channel" | "runId">): string {
  const url = new URL(sessionOpenUrl(s.tab, s.channel ?? null, s.runId ?? null), "http://loki");
  return `${url.pathname}${url.search}`;
}

type Item = Pick<PrdPageItem, "id" | "title" | "status" | "session" | "reason">;

/** Whether a session is really working, said by what it last did. */
export function buildingState(session: PrdSession, now: number): BuildingState {
  if (session.disconnected) return "disconnected";
  const last = session.lastProgressAt ? Date.parse(session.lastProgressAt) : NaN;
  const fresh = Number.isFinite(last) && now - last < WORKING_WINDOW_MS;
  // A session's own "working" goes stale when nothing followed it.
  if (session.state === "working") return Number.isFinite(last) && !fresh ? "stalled" : "working";
  return Number.isFinite(last) && !fresh ? "stalled" : "open";
}

const ORDER: Record<BuildingState, number> = { working: 0, open: 1, stalled: 2, disconnected: 3 };

export function buildingNow(
  items: readonly Item[],
  now: number,
  /** The PRD's version now. */
  version: string | null = null,
): BuildingNow[] {
  return items
    .flatMap((item) => {
      const s = item.session;
      if (!s || (s.state !== "working" && s.state !== "idle")) return [];
      return [
        {
          id: item.id,
          title: item.title,
          state: buildingState(s, now),
          who: [
            // The page starts a session under its item's name; that is above it.
            s.title && !s.title.startsWith(item.id) ? s.title : null,
            s.aiTool,
            s.model,
            s.machine,
          ]
            .filter(Boolean)
            .join(" · "),
          since: s.lastProgressAt,
          href: sessionHref(s),
          startedFrom: s.version && version && s.version !== version ? s.version : null,
          marked: Boolean(s.plan),
        },
      ];
    })
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}

/** What waits, each with its reason, in the order of the PRD. */
export function heldNow(items: readonly Item[]): Array<{ id: string; title: string; why: string }> {
  return items
    .filter((i) => i.status === "held")
    .map((i) => ({
      id: i.id,
      title: i.title,
      why: (i.session?.heldReason ?? i.reason).replace(/^Held: /, ""),
    }));
}

/** One plan in the picker: its name, version and how far along it is (R48). */
export type PrdPlanSummary = {
  slug: string;
  title: string | null;
  version: string | null;
  built: number;
  verified: number;
  total: number;
  inProgress: number;
  held: number;
};

export function planName(slug: string, title?: string | null): string {
  return title ?? slug.replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase());
}

/** "v5.32 · 40 built, 12 verified of 138 · 3 in progress · 1 held". */
export function planLine(plan: PrdPlanSummary): string {
  return [
    plan.version ? `v${plan.version.replace(/^v/i, "")}` : null,
    plan.total > 0 ? builtLine(plan) : "no items yet",
    plan.inProgress > 0 ? `${plan.inProgress} in progress` : null,
    plan.held > 0 ? `${plan.held} held` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
