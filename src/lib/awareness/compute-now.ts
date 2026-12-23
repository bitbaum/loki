/**
 * The live picture, cut to what a person acts on at Compute (R92, R133 item
 * 4): AI tools that are out or nearly, work that waits by project, how many AI
 * tools run outside Loki, and the PRDs that could be read. A project whose PRD
 * could not be read is left out here; its own page says why.
 */
import type { AwarenessPicture } from "./picture";
import { PROVIDERS } from "@/lib/agents/provider-specs";
import { looksLikeId } from "@/lib/compute/session-groups";

const SHORT = ["Out of limit", "Nearly used up"];
const WAITING_SHOWN = 6;
const PROJECTS_SHOWN = 6;

export type WaitingWork = { project: string; stalled: number; queued: number; asking: number };

export function aiToolLabel(id: string): string {
  return PROVIDERS.find((p) => p.id === id)?.label ?? id;
}

export function computeNow(picture: AwarenessPicture): {
  tools: AwarenessPicture["tools"];
  waiting: WaitingWork[];
  outside: number;
  projects: { key: string; done: number | null; left: number }[];
} {
  const waiting = new Map<string, WaitingWork>();
  for (const s of picture.sessions) {
    if (s.outside || !["waiting", "queued", "stalled"].includes(s.state)) continue;
    const label = s.title?.trim() || s.project;
    const project = looksLikeId(label) ? "A session" : label;
    const row = waiting.get(project) ?? { project, stalled: 0, queued: 0, asking: 0 };
    if (s.state === "stalled") row.stalled += 1;
    else if (s.state === "queued") row.queued += 1;
    else row.asking += 1;
    waiting.set(project, row);
  }
  const total = (w: WaitingWork) => w.stalled + w.queued + w.asking;
  return {
    tools: picture.tools.filter((t) => SHORT.includes(t.state)),
    waiting: [...waiting.values()].sort((a, b) => total(b) - total(a)).slice(0, WAITING_SHOWN),
    outside: picture.sessions.filter(
      (s) => s.outside && ["working", "waiting", "unknown"].includes(s.state),
    ).length,
    projects: picture.projects
      .flatMap((p) =>
        p.left.value
          ? [{ key: p.key, done: p.done.value?.length ?? null, left: p.left.value.length }]
          : [],
      )
      .sort((a, b) => b.left - a.left)
      .slice(0, PROJECTS_SHOWN),
  };
}

/** "1 asks you something · 2 went quiet · 1 in line". */
export function waitingWords(w: WaitingWork): string {
  return [
    w.asking ? `${w.asking} ${w.asking === 1 ? "waits" : "wait"} for your answer` : null,
    w.stalled ? `${w.stalled} went quiet` : null,
    w.queued ? `${w.queued} in line to start` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Said when no session works. GitHub's machines are compute too (R94): a run
 * there is named, and "nothing anywhere" is only said when GitHub was read.
 */
export function idleWords(
  picture: Pick<AwarenessPicture, "idleLine">,
  checks: { live: number; read: boolean },
): string {
  if (checks.live > 0) {
    return `No AI tool is working. ${checks.live} ${
      checks.live === 1 ? "check runs" : "checks run"
    } on GitHub.`;
  }
  if (!checks.read) {
    return picture.idleLine.replace(
      "Nothing is running anywhere.",
      "No AI tool is working. Whether GitHub runs something could not be read.",
    );
  }
  return picture.idleLine;
}
