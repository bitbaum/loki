/**
 * The one thing to do next, said at the top of the signed-in home (redesign
 * PRD R134-13.2). In order: an agent that asks or has stalled, the first
 * decision in the Inbox, the next item of a PRD, handing over a PRD, and with
 * no project at all, starting one. Pure.
 */
import type { ProjectProgress } from "@/lib/prd/progress";

export type NextAction = { title: string; why: string; label: string; href: string };

export function nextAction(input: {
  /** A session that waits for the person or has gone quiet, if any. */
  asking: { project: string; name: string; state: string; href: string | null } | null;
  /** The Inbox's first line, if any. */
  decision: { who: string; text: string; action: string; href: string } | null;
  /** Null while it is not known: nothing is said about projects then. */
  projects: readonly ProjectProgress[] | null;
}): NextAction | null {
  const { asking, decision, projects } = input;
  if (asking?.href) {
    return {
      title: asking.name,
      why: `${asking.project} · ${asking.state}`,
      label: "Open session",
      href: asking.href,
    };
  }
  if (decision) {
    return {
      title: decision.text,
      why: `${decision.who} · waits for your decision`,
      label: decision.action,
      href: decision.href,
    };
  }
  if (!projects) return null;
  if (projects.length === 0) {
    return {
      title: "Start your first project",
      why: "Say what you want built. Loki writes the plan with you.",
      label: "New project",
      href: "/projects?new=1",
    };
  }
  for (const p of projects) {
    if (typeof p.prd === "object" && p.prd.next) {
      return {
        title: p.prd.next,
        why: `${p.name} · next in its PRD`,
        label: "Open PRD",
        href: `/projects/${p.id}#prd`,
      };
    }
  }
  const without = projects.find((p) => p.prd === "none");
  if (!without) return null;
  return {
    title: `Hand over a PRD for ${without.name}`,
    why: "Loki builds from it, item by item, and shows what is done.",
    label: "Write the PRD",
    href: `/projects/${without.id}#prd`,
  };
}
