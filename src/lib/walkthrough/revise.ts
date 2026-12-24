/**
 * A comment becomes a revised path.
 *
 * The person writes what they do not like about one path ("too many words on
 * this screen", "call it AI tools", "the button should come first"). A model
 * returns the whole path again with that change made, as data. Nothing a model
 * returns is trusted: it is parsed, checked against the same shape every
 * walkthrough must have, and its id and PRD item are put back, so a revision
 * can never rename what other things point at or break the page that draws it.
 *
 * Pure: the words sent and the check on what comes back. The call is elsewhere.
 */
import { keepSources } from "./figures";
import { PathSchema, type WalkPath } from "./model";

export const COMMENT_MAX = 1000;

export const REVISE_SYSTEM = [
  "You revise one path of a product walkthrough. A path is: what a person wants, the steps they take, why each step exists, and a mock-up screen described as data.",
  "You are given the path as JSON and one comment from the product's owner. Return the whole path as JSON with the comment applied, and nothing else: no prose, no code fence.",
  "Rules:",
  "- Change only what the comment asks for. Leave every other word and block exactly as it is.",
  "- Keep the same JSON shape and the same keys. Keep `id`, `status` and `item` unchanged.",
  "- A screen is `{ blocks: [...] }`. Block kinds: title{text}, big{text}, text{text,tone?}, code{text}, tabs{items,active}, row{label,value?,tone?,action?}, button{label,style?}, choice{label,detail?,selected?}, switch{label,on}, and card{emphasis?,blocks} which holds any of the others but never another card. tone is one of good, warn, bad, muted. button style is one of primary, accent, plain.",
  "- At most 12 blocks on a screen, 8 in a card. At most one card with emphasis: it is the one thing that needs the eye.",
  "- Write as the product speaks: plain words, short sentences, no jargon, no exclamation marks, no emoji. A button says exactly what happens.",
  "- Do not invent measurements. Keep the figures that are there unless the comment gives new ones. A block's `source` says where its figure was measured: leave it as it is, and never add one.",
  "- `ask` is one open question to the owner. If the comment answers it, apply the answer to the screens and steps and leave `ask` out of what you return: an answered question must not be asked again.",
  "- If the comment asks a question or cannot be applied to this path, return the path unchanged.",
].join("\n");

/** One part of one screen the person pointed at. */
export type Target = { screen: "phone" | "desktop"; block: number };

/** The block a target points at, or null when the screen has no such block. */
export function targetBlock(path: WalkPath, target: Target) {
  return path[target.screen]?.blocks[target.block] ?? null;
}

export function reviseUser(path: WalkPath, comment: string, target?: Target): string {
  const about = target ? targetBlock(path, target) : null;
  const pointed = about
    ? `\n\nThe owner pointed at one part of the ${target!.screen} screen, block ${target!.block + 1}: ${JSON.stringify(about)}\nThe comment is about that part. Change that part, and nothing outside the ${target!.screen} screen.`
    : "";
  return `The path:\n${JSON.stringify(path)}${pointed}\n\nThe owner's comment:\n${comment.trim().slice(0, COMMENT_MAX)}`;
}

/**
 * A comment on one part may change only the screen it is on. Whatever else a
 * model touched (the steps, the wording, the other screen) is put back, so
 * pointing at a button can never quietly rewrite what the person does.
 */
export function keepToScreen(was: WalkPath, revised: WalkPath, screen: Target["screen"]): WalkPath {
  const next = revised[screen];
  return next ? { ...was, [screen]: next } : was;
}

export type Revision = { ok: true; path: WalkPath } | { ok: false; reason: string };

/** The first balanced {...} in a model's answer, whatever it wrapped it in. */
function firstObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/** Check a model's answer and pin what a revision may not change. */
export function parseRevision(answer: string, was: WalkPath): Revision {
  const raw = firstObject(answer);
  if (raw === null) return { ok: false, reason: "The answer held no path." };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "The answer was not valid data." };
  }
  const pinned =
    typeof value === "object" && value !== null
      ? { ...value, id: was.id, status: was.status, ...(was.item ? { item: was.item } : {}) }
      : value;
  const parsed = PathSchema.safeParse(pinned);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      reason:
        `The revised path did not fit: ${first?.path.join(".") ?? "path"} ${first?.message ?? ""}`.trim(),
    };
  }
  const emphasised = (s: WalkPath["phone"]) =>
    s.blocks.filter((b) => b.kind === "card" && b.emphasis).length;
  if (
    emphasised(parsed.data.phone) > 1 ||
    (parsed.data.desktop && emphasised(parsed.data.desktop) > 1)
  )
    return {
      ok: false,
      reason: "The revised screen marked more than one thing as the most important.",
    };
  return { ok: true, path: keepSources(was, parsed.data) };
}
