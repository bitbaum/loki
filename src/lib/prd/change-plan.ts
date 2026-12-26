/**
 * Changes to a plan's list, one road for the page and for every AI tool a
 * person connected: a change made in a conversation is on the page at once,
 * with who made it, and is undone there like any other (R47).
 */
import {
  addPrdItemRevision,
  listPrdItemRevisions,
  planPlace,
  type PlanReader,
} from "@/db/queries/prd-item-revisions";
import { prdWhen } from "./create";
import { sameWords } from "./finding";
import { itemNamed, nextItemId } from "./item-layer";
import { ROADMAP_FILE, ROADMAP_SLUG } from "./item-limits";
import { loadPrdPage } from "./load";
import { OWN_PLAN_PHASES, OWN_PLAN_SLUG, withDone } from "./own-plan";
import type { PrdPageData, PrdPageItem } from "./page-data";
import { withBuiltIn } from "./revise-item";

type Kept = Awaited<ReturnType<typeof listPrdItemRevisions>>;
export type OpenPlan = {
  where: NonNullable<ReturnType<typeof planPlace>>;
  kept: Kept;
  items: PrdPageItem[];
  phases: Array<{ key: string; label: string }>;
  /** Null: a plan kept in Loki with nothing in it yet. */
  data: PrdPageData | null;
};

/** A plan as it is now, for a change to it; null when there is none. */
export async function openPlan(reader: PlanReader, slug: string): Promise<OpenPlan | null> {
  const where = planPlace(reader, slug);
  if (!where) return null;
  const kept = await listPrdItemRevisions(where);
  const prd = await loadPrdPage({
    gitUrl: reader.gitUrl,
    viewerId: reader.userId,
    slug,
    keptFor: async () => kept,
  });
  const own = slug === OWN_PLAN_SLUG;
  if (prd.state !== "ready" && !own) return null;
  const data = prd.state === "ready" ? prd.data : null;
  const phases = (data?.phases ?? []).map(({ key, label }) => ({ key, label }));
  return {
    where,
    kept,
    data,
    items: (data?.phases ?? []).flatMap((p) => p.items),
    // It starts empty, and "Later" can be chosen before anything is in it.
    phases: own
      ? [...OWN_PLAN_PHASES, ...phases.filter((p) => !OWN_PLAN_PHASES.some((o) => o.key === p.key))]
      : phases,
  };
}

/** A new item at the end of a phase, with a number nothing else ever had. */
export async function addItem(
  plan: OpenPlan,
  item: { phase: string; title: string; body: string; comment: string },
): Promise<string> {
  const gone = (plan.data?.dropped ?? []).map((d) => ({ id: d.id, alsoKnownAs: [] }));
  const itemId = nextItemId([...plan.items, ...gone], plan.kept, plan.data?.namedIds);
  const last = plan.data?.phases.find((p) => p.key === item.phase)?.items.at(-1);
  await addPrdItemRevision({
    ...plan.where,
    itemId,
    kind: "add",
    comment: item.comment,
    title: item.title,
    body: item.body,
    place: { phase: item.phase, after: last?.id ?? null },
  });
  return itemId;
}

/** The item was built in that pull request. False: the plan said so already. */
export async function markBuilt(plan: OpenPlan, was: PrdPageItem, pull: number): Promise<boolean> {
  const text = withBuiltIn(was.body, pull);
  if (text === (was.body ?? "")) return false;
  await addPrdItemRevision({
    ...plan.where,
    itemId: was.id,
    comment: `Built in #${pull}`,
    title: was.title,
    body: text,
  });
  return true;
}

/** The item is finished, by somebody's word: only where no file or merge can say it. */
export async function markDone(plan: OpenPlan, was: PrdPageItem, words: string): Promise<void> {
  await addPrdItemRevision({
    ...plan.where,
    itemId: was.id,
    comment: "Marked done",
    title: was.title,
    body: withDone(was.body, prdWhen(new Date()).split(",")[0]!, words),
  });
}

export async function takeOff(plan: OpenPlan, was: PrdPageItem, why: string): Promise<void> {
  await addPrdItemRevision({
    ...plan.where,
    itemId: was.id,
    kind: "remove",
    comment: why,
    title: was.title,
    body: was.body ?? "",
  });
}

export type PlanChange = {
  /** Who makes it: shown with the change. */
  by: string;
} & (
  | { op: "add"; title: string; text: string; phase?: string; anyway?: boolean }
  | { op: "change"; item: string; title?: string; text: string }
  | { op: "done"; item: string; pull?: number; text?: string }
  | { op: "remove"; item: string; text: string }
);
export type PlanChanged = { ok: true; item: string; said: string } | { ok: false; why: string };

/** One change asked for by an AI tool on the owner's behalf. */
export async function changePlan(
  reader: PlanReader,
  slug: string,
  change: PlanChange,
): Promise<PlanChanged> {
  const plan = await openPlan(reader, slug);
  if (!plan) return { ok: false, why: "That plan could not be read just now." };
  if (change.op === "add") {
    const asked = change.phase?.trim().toLowerCase();
    const phase = asked
      ? plan.phases.find((p) => p.key.toLowerCase() === asked || p.label.toLowerCase() === asked)
      : (plan.phases.find((p) => p.key === "next") ?? plan.phases.at(-1));
    if (!phase)
      return {
        ok: false,
        why: `There is no phase like that. This plan has: ${plan.phases.map((p) => p.key).join(", ")}.`,
      };
    const same = change.anyway
      ? null
      : sameWords(plan.items, { title: change.title, body: change.text });
    if (same)
      return {
        ok: false,
        why: `Not added: ${same.id} already asks for this ("${same.title}"). Change that one, or send it again with anyway: true if it is something else.`,
      };
    const item = await addItem(plan, {
      phase: phase.key,
      title: change.title,
      body: change.text,
      comment: `Added by ${change.by}`,
    });
    return { ok: true, item, said: `${item} is in the plan, under ${phase.label}.` };
  }
  const was = itemNamed(plan.items, change.item);
  if (!was) return { ok: false, why: `There is no item ${change.item} in this plan.` };
  if (change.op === "change") {
    await addPrdItemRevision({
      ...plan.where,
      itemId: was.id,
      comment: `Changed by ${change.by}`,
      title: change.title ?? was.title,
      body: change.text,
    });
    return { ok: true, item: was.id, said: `${was.id} now reads as you wrote it.` };
  }
  if (change.op === "remove") {
    await takeOff(plan, was, `Removed by ${change.by}: ${change.text}`);
    return {
      ok: true,
      item: was.id,
      said: `${was.id} is off the list. The plan page can undo it.`,
    };
  }
  if (change.pull && !reader.gitUrl)
    return {
      ok: false,
      why: "This project has no repository, so no pull request can count. Leave `pull` out and say in `text` how it was checked.",
    };
  if (change.pull) {
    await markBuilt(plan, was, change.pull);
    return {
      ok: true,
      item: was.id,
      said: `${was.id} counts as built once pull request #${change.pull} is merged.`,
    };
  }
  if (slug !== OWN_PLAN_SLUG)
    return {
      ok: false,
      why:
        slug === ROADMAP_SLUG
          ? `Tick the line in ${ROADMAP_FILE} in the same pull request as the work, or name the pull request with \`pull\`.`
          : "A word does not count here: name the merged pull request with `pull`.",
    };
  await markDone(plan, was, [`by ${change.by}`, change.text].filter(Boolean).join(". "));
  return { ok: true, item: was.id, said: `${was.id} is marked done.` };
}
