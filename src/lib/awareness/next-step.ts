/**
 * The one step that helps most now (R92 point 5), and the picture in words
 * for Loki's own answers. An answer somebody waits for comes before a session
 * that went quiet, and both before new work: they hold up work already begun.
 * Pure.
 */
import { projectTitle } from "@/lib/project-display";
import { formatReset } from "@/lib/tool-state-label";
import { aiToolLabel } from "./compute-now";
import type { AwarenessPicture } from "./picture";

export type NextStep = { title: string; why: string; href: string };

const BUSY = new Set(["working", "queued", "waiting", "stalled"]);

export function bestNextStep(
  picture: AwarenessPicture,
  /** Where a new job would run ("The next job goes to Codex on …"). */
  whereNext: string | null = null,
): NextStep | null {
  const own = picture.sessions.filter((s) => !s.outside);
  const said = (s: (typeof own)[number]) => projectTitle({ name: s.project });
  const oldestFirst = (a: { readAt: string | null }, b: { readAt: string | null }) =>
    (a.readAt ?? "").localeCompare(b.readAt ?? "");
  const asking = own.filter((s) => s.state === "waiting" && s.href).sort(oldestFirst)[0];
  if (asking) {
    return {
      title: `Answer ${said(asking)}`,
      why: `${asking.title ? `"${asking.title}"` : "Its session"} cannot go on without your answer.`,
      href: asking.href!,
    };
  }
  const quiet = own.filter((s) => s.state === "stalled" && s.href).sort(oldestFirst)[0];
  if (quiet) {
    return {
      title: `Look at ${said(quiet)}`,
      why: `${quiet.title ? `"${quiet.title}"` : "Its session"} says it works but went quiet.`,
      href: quiet.href!,
    };
  }
  // The project closest to done, among those nobody works on.
  const free = picture.projects
    .filter(
      (p) =>
        p.next &&
        p.href &&
        !own.some((s) => s.project.toLowerCase() === p.key.toLowerCase() && BUSY.has(s.state)),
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
  return /\b(what(?:'s| is| are)? (?:going on|happening|running|next|left|working|blocked)|what should (?:i|we) do|status|capacity|quota|limits?|how much .*left|which (?:ai )?tools?)\b/i.test(
    text,
  );
}

/** The picture as facts with their read times. What was not read says so. */
export function pictureWords(picture: AwarenessPicture, timeZone?: string): string {
  const at = (iso: string | null) => (iso ? `read ${formatReset(iso, timeZone)}` : "not read");
  const lines = [`Live state of this account, ${at(picture.readAt)}. ${picture.idleLine}`];
  for (const s of picture.sessions.filter((x) => !x.outside).slice(0, 15)) {
    if (!BUSY.has(s.state)) continue;
    const tool = [s.tool && aiToolLabel(s.tool), s.model, s.effort].filter(Boolean).join(" ");
    lines.push(
      `Session: ${s.project}, ${s.title ?? "no title"}, ${s.state}, ${tool || "AI tool unknown"}, on ${s.machine}, ${at(s.readAt)}.`,
    );
  }
  for (const t of picture.tools) {
    const left =
      t.remaining === null ? "share left unknown" : `${Math.round(t.remaining * 100)}% left`;
    const reset = formatReset(t.resetsAt, timeZone);
    lines.push(
      `AI tool: ${aiToolLabel(t.id)} on ${t.machine}, ${t.state}, ${left}, ${
        reset ? `starts again ${reset}` : "reset unknown"
      }, ${at(t.readAt)}, from ${t.source}.`,
    );
  }
  for (const p of picture.projects.slice(0, 20)) {
    lines.push(
      p.left.value
        ? `Project ${p.key}: ${p.done.value ? `${p.done.value.length} ${p.done.value.length === 1 ? "item" : "items"} built, ` : ""}${p.left.value.length} left${
            p.next ? `, next is ${p.next.id} ${p.next.title}` : ""
          }, ${at(p.left.readAt)}.`
        : `Project ${p.key}: PRD state unknown. ${p.left.unknownWhy ?? ""}`.trim(),
    );
  }
  const step = bestNextStep(picture);
  if (step) lines.push(`Best next step: ${step.title}. ${step.why}`);
  return lines.join("\n");
}
