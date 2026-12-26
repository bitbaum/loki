import { NextResponse, type NextRequest } from "next/server";
import {
  addPrdItemRevision,
  choosePrdItemOrder,
  dropPrdItemRevisions,
  listPrdItemRevisions,
  undoPrdItemRevision,
} from "@/db/queries/prd-item-revisions";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { callGroqText, GROQ_STRONG_MODEL } from "@/lib/groq";
import { prdWhen } from "@/lib/prd/create";
import {
  FINDING_SYSTEM,
  findingPrompt,
  parseFinding,
  sameWords,
  withContradiction,
  withReport,
  type Finding,
} from "@/lib/prd/finding";
import { nextItemId, placeAfterStep } from "@/lib/prd/item-layer";
import { loadPrdPage } from "@/lib/prd/load";
import type { PrdDecision, PrdItem } from "@/lib/prd/parse";
import { ITEM_BODY_MAX } from "@/lib/prd/item-limits";
import { ORDER_CHOICES } from "@/lib/prd/queue";
import {
  ITEM_COMMENT_MAX,
  ITEM_REVISE_SYSTEM,
  parseItemRevision,
  reviseItemUser,
  withBuiltIn,
} from "@/lib/prd/revise-item";
import { prdEditor } from "@/lib/prd/route-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { aiShareSpent } from "@/lib/ai-budget/payer";

/**
 * /api/v1/projects/:id/prd/item — change one PRD item by commenting on it.
 *
 * POST   {slug,item,comment}            the item reworded, kept at once.
 * POST   {op:"add",slug,phase,title,body}  a new item at the end of a phase.
 * POST   {op:"remove",slug,item}         the item taken off the list.
 * POST   {op:"move",slug,item,dir}       one step up or down in its phase.
 * POST   {op:"order",slug,item,choice}  pin it, put it off, skip it, or leave it to Loki.
 * POST   {op:"built",slug,item,pull}   it was built in that pull request.
 * DELETE {slug,item}                    undo the newest change to that item.
 *
 * Auth: the browser's cookie session; the project is read as this account. A
 * change is this account's own layer over PRD.md and never writes to the
 * repository; it reaches the file when the item is built. Only someone who
 * can change the project may use it.
 */
const SLUG = z.string().regex(/^[\w.-]{1,80}$/);
const ITEM = z.string().regex(/^[A-Z]{1,3}\d{1,4}(\.\d{1,3})?[a-z]?$/);
const CommentBody = z.object({
  slug: SLUG,
  item: ITEM,
  comment: z.string().trim().min(2).max(ITEM_COMMENT_MAX),
});
const AddBody = z.object({
  op: z.literal("add"),
  slug: SLUG,
  phase: z.string().trim().min(1).max(40),
  title: z.string().trim().min(3).max(160),
  /** What must be true, in the person's words, or a decision's own. */
  body: z.string().trim().min(2).max(ITEM_BODY_MAX),
  /** What the person chose after Loki said it matches something (R54): add it
   *  to that item, keep it marked as a contradiction, or add it as it is. */
  match: z
    .object({ use: z.enum(["report", "contradiction", "separate"]), id: z.string().max(12) })
    .optional(),
});
const RemoveBody = z.object({ op: z.literal("remove"), slug: SLUG, item: ITEM });
const MoveBody = z.object({
  op: z.literal("move"),
  slug: SLUG,
  item: ITEM,
  dir: z.enum(["up", "down"]),
});
const OrderBody = z.object({
  op: z.literal("order"),
  slug: SLUG,
  item: ITEM,
  choice: z.enum([...ORDER_CHOICES, "auto"]),
});
const BuiltBody = z.object({
  op: z.literal("built"),
  slug: SLUG,
  item: ITEM,
  pull: z.number().int().min(1).max(999_999),
});
const ChangeBody = z.union([AddBody, RemoveBody, MoveBody, OrderBody, BuiltBody, CommentBody]);
const UndoBody = z.object({ slug: SLUG, item: ITEM });
const COMMENTS_PER_HOUR = 40;
const COMPARE_WAIT_MS = 12_000;

async function open(params: Promise<{ id: string }>, slug: string) {
  const who = await prdEditor(params);
  if (who instanceof NextResponse) return who;
  return { where: { userId: who.userId, repoPath: who.repoPath, slug }, gitUrl: who.gitUrl };
}

/**
 * What the PRD already says about this: by its words, else by its meaning.
 * "not-compared": no model answered, which is not "nothing like it".
 */
async function matchOf(
  userId: string,
  items: PrdItem[],
  decisions: PrdDecision[],
  finding: Finding,
) {
  const near = sameWords(items, finding);
  if (near || items.length + decisions.length === 0) return near;
  if (!checkRateLimit(`prd-find:${userId}`, COMMENTS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return "not-compared" as const;
  try {
    const asked = callGroqText(findingPrompt(items, decisions, finding), {
      feature: "prd-finding-check",
      payer: { userId },
      systemPrompt: FINDING_SYSTEM,
      model: GROQ_STRONG_MODEL,
      maxTokens: 900,
      temperature: 0,
      timeoutMs: COMPARE_WAIT_MS,
    });
    // The time limit is each AI service's own; a person waits for all of them
    // together, and adding an item is not held up for a comparison.
    const answer = await Promise.race([
      asked,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), COMPARE_WAIT_MS)),
    ]);
    if (answer === null) {
      asked.catch(() => undefined);
      return "not-compared" as const;
    }
    return parseFinding(answer, items, decisions);
  } catch {
    // No model just now: the person's item is not held up for it.
    return "not-compared" as const;
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, ChangeBody);
  if (body instanceof NextResponse) return body;
  const ctx = await open(params, body.slug);
  if (ctx instanceof NextResponse) return ctx;

  const kept = await listPrdItemRevisions(ctx.where);
  const prd = await loadPrdPage({
    gitUrl: ctx.gitUrl,
    viewerId: ctx.where.userId,
    slug: body.slug,
    keptFor: async () => kept,
  });
  if (prd.state !== "ready") return jsonError("Not found", 404, { code: "not-found" });
  const items = prd.data.phases.flatMap((p) => p.items);

  if ("op" in body && body.op === "add") {
    if (!prd.data.phases.some((p) => p.key === body.phase))
      return jsonError("That phase is not in this PRD.", 400, { code: "no-phase" });
    const finding = { title: body.title, body: body.body };
    const { decisions } = prd.data;
    let compared = true;
    if (!body.match) {
      const match = await matchOf(ctx.where.userId, items, decisions, finding);
      if (match === "not-compared") compared = false;
      else if (match) return jsonOk({ kept: false, match });
    }
    const same = body.match?.use === "report" && items.find((i) => i.id === body.match!.id);
    if (same) {
      await addPrdItemRevision({
        ...ctx.where,
        itemId: same.id,
        comment: `Also reported: ${body.title}`,
        title: same.title,
        body: withReport(same.body, finding, prdWhen(new Date())),
      });
      return jsonOk({ item: same.id, kept: true });
    }
    const against =
      body.match?.use === "contradiction"
        ? (items.find((i) => i.id === body.match!.id)?.title ??
          decisions.find((d) => d.id === body.match!.id)?.decision)
        : undefined;
    const text = against
      ? withContradiction(body.body, {
          kind: "against",
          id: body.match!.id,
          title: against,
          why: null,
        })
      : body.body;
    // A dropped item keeps its ID: it is never given to another.
    const gone = (prd.data.dropped ?? []).map((d) => ({ id: d.id, alsoKnownAs: [] }));
    const itemId = nextItemId([...items, ...gone], kept, prd.data.namedIds);
    const last = prd.data.phases.find((p) => p.key === body.phase)?.items.at(-1);
    await addPrdItemRevision({
      ...ctx.where,
      itemId,
      kind: "add",
      comment: body.body,
      title: body.title,
      body: text,
      place: { phase: body.phase, after: last?.id ?? null },
    });
    return jsonOk({ item: itemId, kept: true, compared });
  }

  const was = items.find((i) => i.id === body.item);
  if (!was) return jsonError("Not found", 404, { code: "not-found" });
  // Added here once and in the file by now: the file's wording is the base,
  // and the old notes about it are done.
  if (!was.added && kept.some((k) => k.kind === "add" && k.itemId === was.id))
    await dropPrdItemRevisions({ ...ctx.where, itemId: was.id });

  if ("op" in body && body.op === "order") {
    const choice = body.choice === "auto" ? null : body.choice;
    await choosePrdItemOrder({ ...ctx.where, itemId: was.id, title: was.title, choice });
    return jsonOk({ item: was.id, kept: true });
  }

  if ("op" in body && body.op === "built") {
    const text = withBuiltIn(was.body, body.pull);
    if (text === (was.body ?? "")) return jsonOk({ item: was.id, kept: false });
    await addPrdItemRevision({
      ...ctx.where,
      itemId: was.id,
      comment: `Built in #${body.pull}`,
      title: was.title,
      body: text,
    });
    return jsonOk({ item: was.id, kept: true });
  }

  if ("op" in body) {
    const place = body.op === "move" ? placeAfterStep(items, was.id, body.dir) : null;
    if (body.op === "move" && !place) return jsonOk({ item: was.id, kept: false });
    await addPrdItemRevision({
      ...ctx.where,
      itemId: was.id,
      kind: body.op,
      comment: body.op === "move" ? body.dir : "removed",
      title: was.title,
      body: was.body ?? "",
      place,
    });
    return jsonOk({ item: was.id, kept: true });
  }

  if (!checkRateLimit(`prd-item:${ctx.where.userId}`, COMMENTS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many comments in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });

  let answer: string;
  try {
    answer = await callGroqText(reviseItemUser(was, body.comment), {
      feature: "prd-item-revise",
      payer: { userId: ctx.where.userId },
      systemPrompt: ITEM_REVISE_SYSTEM,
      maxTokens: 2000,
      temperature: 0.2,
      timeoutMs: 30_000,
    });
  } catch (e) {
    const spent = aiShareSpent(e);
    if (spent) return jsonError(spent, 429, { code: "share-spent" });
    return jsonError("No AI answered just now. Your comment is not lost: send it again.", 503, {
      code: "no-model",
    });
  }
  const next = parseItemRevision(answer);
  if (!next)
    return jsonError("The change could not be read. Try saying it another way.", 422, {
      code: "unusable-answer",
    });
  if (next.title === was.title && next.body === (was.body ?? ""))
    return jsonOk({ title: was.title, body: was.body, kept: false });

  await addPrdItemRevision({ ...ctx.where, itemId: was.id, comment: body.comment, ...next });
  return jsonOk({ ...next, kept: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, UndoBody);
  if (body instanceof NextResponse) return body;
  const ctx = await open(params, body.slug);
  if (ctx instanceof NextResponse) return ctx;
  const undone = await undoPrdItemRevision({ ...ctx.where, itemId: body.item });
  return jsonOk({ undone });
}
