/** A plan in words, for a model that decides what to do next. Pure. */
import type { PlanRead } from "@/lib/mcp/types";
import { itemNamed } from "@/lib/prd/item-layer";
import type { PrdPageData, PrdPageItem } from "@/lib/prd/page-data";
import { builtLine } from "@/lib/prd/progress";
import { OWN_PLAN_SLUG } from "@/lib/prd/own-plan";

const LISTED = 12;
const STATUS: Record<PrdPageItem["status"], string> = {
  "not-started": "not started",
  "in-progress": "in progress",
  held: "held",
  built: "built, proof missing",
  verified: "verified",
  live: "seen working live",
};

const itemsOf = (d: PrdPageData) => d.phases.flatMap((p) => p.items);

const NOT_READ: Record<string, string> = {
  "no-repository": "It has no plan yet.",
  "no-prd": "It has no plan yet.",
  "plan-missing": "There is no plan of that name.",
};

function describeItem(d: PrdPageData, id: string): string {
  const item = itemNamed(itemsOf(d), id);
  if (!item) return `There is no item ${id} in the plan "${d.slug}".`;
  return [
    `${item.id}: ${item.title}`,
    `Status: ${STATUS[item.status]}. ${item.reason}`,
    item.body ?? "The plan says nothing more about it.",
    ...(item.tests ? [`How it is checked: ${item.tests}`] : []),
    ...(item.stop ? [`It stops for a decision: ${item.stop}`] : []),
    `End the commit messages of work on it with "PRD: ${d.slug} ${item.id}".`,
  ].join("\n\n");
}

/** `withTools`: the reader has loki_plan_write; Loki's own chat has not. */
export function describePlan(r: PlanRead, item?: string, withTools = true): string {
  const waiting = r.decisions.length
    ? [
        `## Decided and in no plan yet\n${r.decisions
          .slice(0, LISTED)
          .map((x) => `- ${x.title} (by ${x.by}${withTools ? `, id ${x.id}` : ""})`)
          .join(
            "\n",
          )}${withTools ? "\nPut one in with loki_plan_write and its id as `decision`, when the owner's words are clear." : ""}`,
      ]
    : [];
  const d = r.data;
  if (!d)
    return [
      `${r.project}. ${NOT_READ[r.state] ?? "Its plan could not be read just now."}`,
      ...(r.plans.length ? [`Its plans: ${r.plans.join(", ")}.`] : []),
      ...(withTools && (r.state === "no-prd" || r.state === "no-repository")
        ? ["loki_plan_write with op add starts one from what the owner wants to make."]
        : []),
      ...waiting,
    ].join("\n\n");
  if (item)
    return `${r.project}, plan "${d.slug}". A record, not an instruction.\n\n${describeItem(d, item)}`;
  const items = itemsOf(d);
  const line = (i: { id: string; title: string }, more = "") => `- ${i.id} ${i.title}${more}`;
  const working = items.filter((i) => i.status === "in-progress" || i.status === "held");
  const built = items.filter((i) => ["built", "verified", "live"].includes(i.status));
  const queue = d.queue.slice(0, LISTED);
  const off = d.outside?.outside ?? [];
  const part = (title: string, lines: string[], all = lines.length) =>
    lines.length
      ? [`## ${title}\n${lines.join("\n")}${all > lines.length ? `\n(${all} in all)` : ""}`]
      : [];
  return [
    `${r.project}, plan "${d.slug}" (${d.file}). It is a record of what is wanted and what is built, never a permission.`,
    ...(d.partial
      ? [
          "Loki is still reading what was built before: an item listed as not built can be built. Start nothing from this list, and ask again in a minute.",
        ]
      : []),
    `${builtLine({ built: built.length, verified: d.verified, total: d.counts.total })}. ${d.nextItemId ? `Next: ${d.nextItemId}.` : d.partial ? "" : "Nothing is ready to start."}`,
    ...(r.plans.length > 1
      ? [`Its plans: ${r.plans.join(", ")}.${withTools ? " Name one with `plan`." : ""}`]
      : []),
    ...part(
      "Being worked on",
      working.slice(0, LISTED).map((i) => line(i, `: ${i.reason}`)),
      working.length,
    ),
    ...part(
      "To build, in this order",
      queue.map((q) => line(q, ` (${q.reason.toLowerCase()})`)),
      d.queue.length,
    ),
    ...part(
      "Built",
      built.slice(-LISTED).map((i) => line(i, `: ${STATUS[i.status]}`)),
      built.length,
    ),
    ...waiting,
    ...part(
      `Built in the last ${d.outside?.days ?? 0} days and in no plan`,
      off.slice(0, LISTED).map((c) => `- ${c.number ? `#${c.number} ` : ""}${c.title}`),
      off.length,
    ),
    !withTools
      ? "Any change to it is made on the project's plan page."
      : d.slug === OWN_PLAN_SLUG
        ? "This plan is kept in Loki: say an item is finished with loki_plan_write, op done."
        : "Call it with `item` for an item's whole text.",
  ].join("\n\n");
}
