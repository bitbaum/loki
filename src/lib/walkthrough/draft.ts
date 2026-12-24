/**
 * A plan drawn from an idea, before there is any code (found by walking as a
 * person with an idea and no repository, 16 Dec 2026: the PRD tab and the Plan
 * page both stopped at "no repository").
 *
 * The person writes what they want to make. A model returns a walkthrough:
 * each thing a visitor or the owner comes to do, the steps, why each step is
 * there, and the screen as data. Nothing a model returns is trusted: it is
 * parsed and checked against the shape every walkthrough has. The plan is kept
 * in Loki, as that account's own, until the project has a repository.
 *
 * Pure: the words sent and the check on what comes back.
 */
import { keepSources } from "./figures";
import { PathSchema, WalkthroughSchema, type WalkPath, type Walkthrough } from "./model";

export const BRIEF_MIN = 12;
export const BRIEF_MAX = 1500;
/** The slug a plan kept in Loki goes by, where a repository's plan has its PRD's folder name. */
export const IDEA_SLUG = "idea";
/** What stands where "owner/repo" stands for a plan read from a repository. */
export const ideaRepoPath = (projectId: string) => `project:${projectId}`;
export const isIdeaRepoPath = (repoPath: string) => repoPath.startsWith("project:");

export const DRAFT_SYSTEM = [
  "You draw the first plan for something a person wants made: a website, a small app, a tool. They are not a programmer. You are given its name and what they wrote about it.",
  "Return one JSON object and nothing else: no prose, no code fence.",
  'Shape: { "title", "intro", "paths": [ { "id", "title", "status": "proposal", "want", "steps": [ { "does", "why" } ], "ask"?, "phone": { "blocks": [...] } } ] }.',
  'Write 3 to 6 paths. A path is one thing a person comes to do, named as they would say it ("Book a table", "See what is on tonight"). Cover the people the idea names: usually a visitor, and the owner who runs it.',
  '"id" is lowercase words joined by hyphens, 3 to 40 characters, unique. "title" at most 80 characters. "intro" one or two sentences on what this is, at most 400 characters.',
  '"want" is what the person wants, in their own words, first person, at most 300 characters.',
  '"steps": 2 to 5, each { "does": what the person does (at most 110 characters), "why": why that step is needed (at most 250) }. A step that cannot say why is left out.',
  '"ask" is optional: the one decision only the owner can make for this path, as a question. Leave it out when there is none.',
  'A screen is { "blocks": [...] }, 4 to 10 blocks. Block kinds: title{text}, big{text}, text{text,tone?}, tabs{items,active}, row{label,value?,tone?,action?}, button{label,style?}, choice{label,detail?,selected?}, switch{label,on}, and card{emphasis?,blocks} holding up to 6 of the others, never a card. tone: good, warn, bad, muted. style: primary, accent, plain. At most one card with emphasis. Every block needs "kind".',
  "Screens show a realistic moment with real words for this idea, never placeholder text. Plain words, short sentences, no jargon, no exclamation marks, no emoji. A button says exactly what happens.",
  "Do not invent prices, opening hours, addresses or numbers the person did not give. Where a figure is needed to make the screen readable, use one and put the word example beside it.",
  "Add nothing the person did not ask for: no accounts, payments or apps unless they said so.",
].join("\n");

export function draftUser(name: string, brief: string): string {
  return `Name: ${name.trim().slice(0, 120)}\n\nWhat they wrote:\n${brief.trim().slice(0, BRIEF_MAX)}`;
}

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

export type Draft = { ok: true; walkthrough: Walkthrough } | { ok: false; reason: string };

/**
 * Small slips a model makes that are not worth losing a plan over: an
 * optional field sent as "" or null is the same as not sent, and a string has
 * no space around it. Nothing is invented; things are only left out.
 */
function tidy(value: unknown): unknown {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(tidy).filter((v) => v !== "" && v != null);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const t = tidy(v);
      if (t !== "" && t != null) out[k] = t;
    }
    return out;
  }
  return value;
}

const cut = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : v);
/** A plan needs enough to look at: fewer than this and it is drawn again. */
const PATHS_MIN = 2;

/**
 * Check a drawn plan. Every path is "proposal" and names no PRD item, whatever
 * the model wrote: nothing is built and there is no PRD yet. A path that does
 * not fit the shape is left out, not repaired; the plan stands if enough fit.
 */
export function parseDraft(answer: string): Draft {
  const json = firstObject(answer);
  if (!json) return { ok: false, reason: "The answer was not data." };
  let value: unknown;
  try {
    value = tidy(JSON.parse(json));
  } catch {
    return { ok: false, reason: "The answer was not valid data." };
  }
  if (!value || typeof value !== "object")
    return { ok: false, reason: "The answer was not a plan." };
  const raw = value as { title?: unknown; intro?: unknown; paths?: unknown };
  const paths: WalkPath[] = [];
  const seen = new Set<string>();
  let firstProblem: string | null = null;
  for (const p of Array.isArray(raw.paths) ? raw.paths : []) {
    if (!p || typeof p !== "object") continue;
    const { item: _item, desktop: _desktop, ...rest } = p as Record<string, unknown>;
    const parsed = PathSchema.safeParse({ ...rest, status: "proposal" });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      firstProblem ??= `${issue?.path.join(".") ?? "path"}: ${issue?.message ?? "does not fit"}`;
      continue;
    }
    if (seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    paths.push(keepSources(null, parsed.data));
  }
  if (paths.length < PATHS_MIN)
    return { ok: false, reason: firstProblem ?? "The plan had too few screens." };
  const parsed = WalkthroughSchema.safeParse({
    title: cut(raw.title, 100),
    intro: cut(raw.intro, 500),
    paths: paths.slice(0, 20),
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      reason: `${first?.path.join(".") ?? "plan"}: ${first?.message ?? "does not fit"}`,
    };
  }
  return { ok: true, walkthrough: parsed.data };
}
