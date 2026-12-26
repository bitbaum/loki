/**
 * The one step that helps most now (R92 point 5), and the picture in words
 * for Loki's own answers. An answer somebody waits for comes before a session
 * that went quiet, and both before new work: they hold up work already begun.
 * Pure.
 */
import { projectTitle } from "@/lib/project-display";
import { formatReset } from "@/lib/tool-state-label";
import { aiToolLabel } from "./compute-now";
import { workName, workWhere } from "@/lib/status/work-now";
import type { AwarenessPicture } from "./picture";

export type NextStep = { title: string; why: string; href: string };

export function bestNextStep(
  picture: AwarenessPicture,
  /** Where a new job would run ("A new session goes to Codex on …"). */
  whereNext: string | null = null,
): NextStep | null {
  const { work } = picture;
  const asking = work.waiting.find((e) => e.tab !== null);
  if (asking) {
    return {
      title: `Answer ${asking.project}`,
      why: `${asking.title ? `"${asking.title}"` : "Its session"} cannot go on without you: ${asking.line.toLowerCase()}.`,
      href: asking.href,
    };
  }
  const quiet = work.silent.find((e) => e.tab !== null);
  if (quiet) {
    return {
      title: `Look at ${quiet.project}`,
      why: `${quiet.title ? `"${quiet.title}"` : "Its session"} should be working. ${quiet.line}.`,
      href: quiet.href,
    };
  }
  const busy = new Set(
    [...work.working, ...work.queued].flatMap((e) => (e.projectKey ? [e.projectKey] : [])),
  );
  // The project closest to done, among those nobody works on.
  const free = picture.projects
    .filter(
      (p) =>
        p.next && p.href && ![...busy].some((key) => key.toLowerCase() === p.key.toLowerCase()),
    )
    .sort((a, b) => (a.left.value?.length ?? 0) - (b.left.value?.length ?? 0))[0];
  if (!free) return null;
  return {
    title: `Start ${free.next!.id} in ${projectTitle({ name: free.key })}`,
    why: [`${free.next!.title.replace(/\.$/, "")}.`, whereNext].filter(Boolean).join(" "),
    href: free.href!,
  };
}

/** A question about the state of things, as people ask it. */
export function asksForPicture(text: string): boolean {
  return /\b(what(?:'s| is| are)? (?:going on|happening|running|next|left|working|blocked|built|done|planned)|what comes next|how far (?:along|is|are)|what should (?:i|we) do|status|capacity|quota|limits?|how much .*left|which (?:ai )?tools?|(?:the|our|its) plan|planned|prd|road ?map|(?:have|did) (?:we|i|you) (?:built|build|ship(?:ped)?|make|made))\b/i.test(
    text,
  );
}

/**
 * The picture as facts for an answer. Every time is in the reader's zone, and
 * nothing here is an id, a folder or an error: what goes in comes back out in
 * the answer. What was not read says so.
 */
export function pictureWords(picture: AwarenessPicture, timeZone?: string): string {
  const at = (iso: string | null) => (iso ? `read ${formatReset(iso, timeZone)}` : "not read");
  const lines = [`Live state of this account, ${at(picture.readAt)}. ${picture.idleLine}`];
  const { working, waiting, silent, queued } = picture.work;
  for (const e of [...waiting, ...silent, ...working, ...queued].slice(0, 15)) {
    const since = formatReset(e.since, timeZone);
    lines.push(
      `Session: ${workName(e)}, ${e.line.toLowerCase()}${since ? `, since ${since}` : ""}, ${
        workWhere(e) || "AI tool and computer not reported"
      }.`,
    );
  }
  for (const t of picture.tools) {
    const left =
      t.remaining === null ? "share left unknown" : `${Math.round(t.remaining * 100)}% left`;
    const reset = formatReset(t.resetsAt, timeZone);
    lines.push(
      `AI tool: ${aiToolLabel(t.id)} on ${t.machine}, ${t.state}, ${left}, ${
        reset ? `starts again ${reset}` : "reset unknown"
      }, ${at(t.readAt)}.`,
    );
  }
  for (const p of picture.projects.slice(0, 20)) {
    lines.push(
      p.left.value
        ? `Project ${projectTitle({ name: p.key })}: ${p.done.value ? `${p.done.value.length} ${p.done.value.length === 1 ? "item" : "items"} built, ` : ""}${p.left.value.length} left${
            p.next ? `, next is ${p.next.title}` : ""
          }, ${at(p.left.readAt)}.`
        : `Project ${projectTitle({ name: p.key })}: ${p.unread ?? "its plan was not read"}.`,
    );
  }
  const step = bestNextStep(picture);
  if (step) lines.push(`Best next step: ${step.title}. ${step.why}`);
  return lines.join("\n");
}
