/**
 * A comment becomes a reworded PRD item, shown at once.
 *
 * Until now a change to a PRD went to a coding agent, which opened a pull
 * request: minutes, and a coding session, for a sentence. Here a model returns
 * the item's title and text with the comment applied. The answer is checked,
 * kept as the account's own layer over PRD.md, and reaches the file when the
 * item is built. The item's ID, phase, tests and stop point cannot be changed
 * this way: they are what the build and its evidence hang on.
 *
 * Pure: the words sent, the check on the answer, and laying changes over items.
 */
import { z } from "zod";
import { parseModelJson } from "@/lib/ai/model-json";
import { ITEM_COMMENT_MAX } from "./item-limits";

export { ITEM_COMMENT_MAX };

const Answer = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(1).max(4000),
});
export type ItemText = z.infer<typeof Answer>;

export const ITEM_REVISE_SYSTEM = [
  "You revise one item of a product requirements document. You are given the item's title and its text (Markdown), and one comment from the product's owner.",
  'Return JSON and nothing else: {"title": "...", "body": "..."} with the comment applied.',
  "Rules:",
  "- Change only what the comment asks for. Keep every other sentence as it is.",
  "- Keep it a requirement: what must be true for the person using the product, not how to code it.",
  "- Plain words, short sentences, no exclamation marks, no emoji. Do not invent measurements or dates.",
  "- Do not mention item IDs other than those already in the text.",
  "- If the comment asks a question or cannot be applied, return the title and text unchanged.",
].join("\n");

export function reviseItemUser(
  item: { title: string; body: string | null },
  comment: string,
): string {
  return `Title: ${item.title}\n\nText:\n${item.body ?? "(none yet)"}\n\nThe owner's comment:\n${comment.trim().slice(0, ITEM_COMMENT_MAX)}`;
}

export function parseItemRevision(answer: string): ItemText | null {
  let value: unknown;
  try {
    value = parseModelJson(answer);
  } catch {
    return null;
  }
  const parsed = Answer.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The item's text with the pull request it was built in as its evidence, for
 *  work that shipped without naming the item. The merge is still read. */
export function withBuiltIn(body: string | null, pull: number): string {
  const was = body ?? "";
  return new RegExp(`\\*\\*Linked evidence:\\*\\*[^\\n]*#${pull}\\b`).test(was)
    ? was
    : `${was}\n\n**Linked evidence:** #${pull}`.trim();
}

export type KeptItemChange = {
  itemId: string;
  comment: string;
  title: string;
  body: string;
  createdAt: Date;
};

/**
 * Lay kept changes over items, in place of their title and text. The newest
 * change per item wins. Each changed item carries the comments it came from,
 * oldest first, so the page can say "2 changes of yours" and offer Undo.
 */
export function withItemChanges<T extends { id: string; title: string; body: string | null }>(
  items: readonly T[],
  kept: readonly KeptItemChange[],
): Array<T & { yourChanges?: string[] }> {
  const newestFirst = [...kept].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return items.map((item) => {
    const mine = newestFirst.filter((k) => k.itemId === item.id);
    if (mine.length === 0) return item;
    return {
      ...item,
      title: mine[0]!.title,
      body: mine[0]!.body,
      yourChanges: mine.map((k) => k.comment).reverse(),
    };
  });
}

export { CHANGED_ITEM_BRIEF } from "./item-brief";
