/**
 * What an agent is told when a person presses a button on a walkthrough.
 * Pure. Sent through the same door as a PRD item (/api/control/tab-inject),
 * whose limit is 4000 characters, so the path is sent compact and cut last.
 */
import type { WalkPath } from "./model";

export const WALK_PROMPT_MAX = 3800;
const FILE = (slug: string) => `docs/prd/${slug}/WALKTHROUGH.json`;

/** "Build this": one path, as the owner last left it. */
export function buildPathPrompt(input: { slug: string; path: WalkPath; changed: boolean }): string {
  const { slug, path } = input;
  const head = [
    `Build one path of this project's walkthrough: "${path.title}" (${path.id}) in ${FILE(slug)}.`,
    path.item
      ? `It delivers PRD item ${path.item} in docs/prd/${slug}/PRD.md: read that item first.`
      : null,
    "The walkthrough is the agreed design: what the person wants, each step and why it exists, and the screen as data. Build the product so a person can do exactly this, at phone and computer width, using the project's existing components and design tokens. Do not add steps, screens or words the path does not have.",
    input.changed
      ? `The owner changed this path on the walkthrough page. The version below is the agreed one: write it into ${FILE(slug)} in place of the path with the same id, in the same change.`
      : null,
    path.item
      ? `One pull request, with [${path.item}] in its title: the plan page reads this piece's state from that, not from the file. Do not type a "status" for it.`
      : `When it works, set this path's "status" to "live" in ${FILE(slug)} in the same change. One pull request.`,
    "The path:",
  ]
    .filter(Boolean)
    .join("\n");
  const room = WALK_PROMPT_MAX - head.length - 1;
  const data = JSON.stringify(path);
  // The steps and the phone screen are the design; the wide screen is cut first.
  const compact =
    data.length <= room
      ? data
      : JSON.stringify({ ...path, desktop: undefined, removed: undefined });
  return `${head}\n${compact.slice(0, room)}`;
}

/** "Draw the walkthrough": none exists for this PRD yet. */
export function drawWalkthroughPrompt(slug: string): string {
  return [
    `Write ${FILE(slug)} for the PRD at docs/prd/${slug}/PRD.md. Change no other file. One pull request.`,
    "It shows what the PRD describes, before it is built: one path per thing a person comes to do. Read the PRD and the pages that exist, then write 4 to 12 paths.",
    'The file is JSON: { "title", "intro", "paths": [ { "id" (lowercase-with-hyphens), "title", "status"? (only for a path with no "item": "live" if a person can do it today, "built-off" if built and switched off, "proposal" if not built; a path with an "item" takes its state from the evidence for that item, so write "built-off" there only when it is built and switched off), "want" (what the person wants, in their words), "steps": [ { "does", "why" } ], "removed"?: [what was taken away so nobody reads or presses in vain], "ask"?: (the one open decision for the owner), "item"?: ("R12", the PRD item it delivers), "phone": { "blocks": [...] }, "desktop"?: { "blocks": [...] } } ] }.',
    "A screen's blocks, at most 12: title{text}, big{text}, text{text,tone?}, code{text}, tabs{items,active}, row{label,value?,tone?,action?}, button{label,style?}, choice{label,detail?,selected?}, switch{label,on}, and card{emphasis?,blocks} holding up to 8 of the others, never a card. tone: good, warn, bad, muted. style: primary, accent, plain. At most one card with emphasis per screen.",
    'Rules: every step says why it is needed; a step that cannot say why is removed. Screens show a realistic state with real words, never placeholder text. Check status against the code, not the PRD\'s wording. A measured figure carries its source on its block: "source": {"what", "period", "readAt": "YYYY-MM-DD", "href"?}. Never write a source for a figure you did not read; without one the page marks it as an example. Plain words, short sentences.',
    "The shape is checked by src/lib/walkthrough/model.ts where the project has it; otherwise keep exactly to the shape above.",
  ].join("\n");
}

/** "Draw it": one PRD item that no path delivers yet (R955). */
export function drawItemPrompt(slug: string, item: { id: string; title: string }): string {
  return [
    `Add one path to ${FILE(slug)} for PRD item ${item.id} ("${item.title}") in docs/prd/${slug}/PRD.md. Change no other file. One pull request.`,
    `Read the item and the pages that exist first. If the item changes nothing a person sees or presses, add no path: say so in the pull request and close it.`,
    `Otherwise write the path the way the others in the file are written, with "item": "${item.id}" and no "status": what the person wants in their words, each step with why it is needed, and the phone screen as blocks (the wide screen only if it differs).`,
    'Screens show a realistic state with real words. A measured figure carries its source on its block: "source": {"what", "period", "readAt": "YYYY-MM-DD", "href"?}. Never write a source for a figure you did not read; without one the page marks it as an example. Plain words, short sentences.',
    "The shape is checked by src/lib/walkthrough/model.ts where the project has it.",
  ].join("\n");
}
