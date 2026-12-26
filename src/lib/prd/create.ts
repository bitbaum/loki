/**
 * Creating a PRD in Loki, and changing one (redesign PRD 9A.2, items R5.4
 * and R5.7).
 *
 * How it is done here: Loki does not write the PRD with a model of its own.
 * It starts a session in the project's tab, on whichever AI tool the person
 * uses there, and tells it exactly what a Loki PRD holds and in which shape
 * (the shape the PRD page reads: lib/prd/parse). The PRD arrives as a draft
 * pull request, so nothing writes into a PRD except through one (PRD 9A.1).
 * That is "any AI model the person can use" (R5.7) with nothing new to pay
 * for, and the same road an item's build takes (lib/prd/start).
 *
 * The person's own words go in verbatim, with the time they were said, and
 * the session is told to keep them so. They are never cut to fit: the form
 * takes no more than fits (PRD_WORDS_MAX), and says more can be said in the
 * session.
 *
 * Pure: the words that are sent.
 */

import { ROADMAP_FILE, ROADMAP_SLUG } from "./item-limits";

/** tab-inject takes 4000 characters; the instructions around the words take the rest. */
export const PRD_WORDS_MAX = 1500;

/** A PRD's folder name from a title: "Heidi's checkout" → "heidis-checkout". */
export function prdSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** "11 Dec 2026, 08:45 Europe/Zurich": how a PRD writes a time. */
export function prdWhen(at: Date, timeZone = "Europe/Zurich"): string {
  const d = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(at);
  const t = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(at);
  return `${d}, ${t} ${timeZone}`;
}

const quote = (words: string) =>
  words
    .trim()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

/** What a session does with something new, so the PRD stays one document (R54). */
const FINDINGS =
  'A new finding goes into the section of the area it is about, never to the end of the file. The same problem or wish as an existing item is added to that item ("**Also reported <when>:** …"), not filed again. One that goes against an existing item or decision is written over neither: it ends with "**Contradicts <ID>:** <what each side says>" and waits for the owner.';

/**
 * The shape the PRD page reads, said once for both instructions. A PRD that
 * keeps it shows up on the page with its checklist the moment it is merged.
 */
const SHAPE = [
  "Line 3 is the version line, exactly: **Version 1**, <day month year>, <hh:mm> Europe/Zurich: <what this version is>.",
  'The build plan is a section of phases ("### Phase 0: <name>") whose items are bullets that open with a bold ID ("- **R1** …").',
  'The item index is a table under a heading that starts "Appendix D", with the columns: ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop. One row per item, IDs R1, R2, R2.1 …, unique. Under Mockups: the picture, or "not drawn".',
  FINDINGS,
  "Decisions for the owner are a table: # | Decision | Recommendation | Why, with IDs D1, D2 …",
].join("\n");

export function createPrdPrompt(input: {
  /** The project's name, as the person calls it. */
  project: string;
  title: string;
  words: string;
  saidAt: Date;
  /** The branch pull requests go into. */
  batchBranch: string;
  /** The first number no other plan of the project uses (R48). */
  freeFrom?: number;
}): string {
  const slug = prdSlug(input.title) || prdSlug(input.project) || "prd";
  return [
    `Write a PRD for ${input.project}: "${input.title.trim()}". Write it now, as version 1; do not start building anything.`,
    "",
    `The owner's own words, said ${prdWhen(input.saidAt)}. Put them in the PRD's first section verbatim, with that time, and never replace them with a paraphrase. Where the words and the PRD disagree, the words win:`,
    quote(input.words),
    "",
    `Save it as docs/prd/${slug}/PRD.md. Read what exists first (the code, AGENTS.md, the docs, the design system, the live site if there is one) and ask the owner only what that does not answer. Do not wait for answers: whatever you assume, mark "proposed", and put each open question in the decisions table with your recommended answer.`,
    "",
    "It reads as one document, in this order: the vision (the owner's words, what it is, who it is for, its stack and its state today); the approach and its reasoning (what is done, in what order and why; ground rules from the project's own standing files; decisions for the owner; stop points; known gaps, said honestly); the requirements per area and page with acceptance criteria; the open queue in build order (the build plan and the item index); then Done, empty in version 1.",
    "",
    "Keep this shape, which the PRD page reads:",
    SHAPE,
    ...(input.freeFrom
      ? [
          `The project has other plans: number this one's items from R${input.freeFrom}, so no ID is in two plans.`,
        ]
      : []),
    "",
    `Open a draft pull request into ${input.batchBranch} with only that file, titled "[PRD] ${input.title.trim()}". Do not merge it.`,
  ].join("\n");
}

/** What a plan is read for, one after the other, each with its own question. */
export const REVIEW_PASSES = [
  "Truth: does each statement about today's product hold in the code and on the live site?",
  "Gaps: what would a builder have to ask before starting (empty and failed states, a phone, access, money, data)?",
  "Order: does each item need only what comes before it?",
  "Proof: can someone else tell from its tests whether it is done?",
] as const;

/**
 * A plan read by someone who did not write it (R5.4). What the passes find
 * comes back as a proposed new version, through the same road as any change.
 */
export function reviewPrdPrompt(input: {
  slug: string;
  version: string | null;
  /** What to look at above all, in the person's words; may be empty. */
  words: string;
  saidAt: Date;
  batchBranch: string;
  keptPrivate?: boolean;
}): string {
  const passes = REVIEW_PASSES.map((p, i) => `${i + 1}. ${p}`).join("\n");
  return changePrdPrompt({
    ...input,
    section: null,
    lead: [
      `Review the PRD "${input.slug}"${input.version ? ` (now version ${input.version})` : ""} as someone who did not write it. Change only the PRD; do not build anything. Make these passes one after another, each over all of it:`,
      passes,
      "Say on the version line how much each pass found, also nothing.",
    ].join("\n"),
  });
}

export function changePrdPrompt(input: {
  slug: string;
  /** The version being changed, as the PRD writes it; null when it names none. */
  version: string | null;
  /** The section the person was reading, when they were reading one. */
  section: string | null;
  words: string;
  saidAt: Date;
  batchBranch: string;
  /** The PRD is kept outside the repository: its text must not reach it. */
  keptPrivate?: boolean;
  /** What to do, in place of "change it as the owner says". */
  lead?: string;
}): string {
  const said = input.words.trim().length > 0;
  if (input.slug === ROADMAP_SLUG)
    return [
      input.lead ??
        `Change ${ROADMAP_FILE}, this project's plan. Change only that file; do not build anything.`,
      ...(said
        ? ["", `The owner's own words, said ${prdWhen(input.saidAt)}:`, quote(input.words)]
        : []),
      "",
      "Keep its shape: ## Now, ## Next, ## Later and ## Shipped; ### for a part; - [ ] and - [x] for its lines. Tick a line only when it is true for the people who use the product. Change what the words ask and what follows from them, nothing else.",
      "",
      `Open a draft pull request into ${input.batchBranch} with only that file. Do not merge it.`,
    ].join("\n");
  return [
    input.lead ??
      `Change the PRD "${input.slug}"${input.version ? ` (now version ${input.version})` : ""}${
        input.section ? `, in or around its section "${input.section}"` : ""
      }. Change only the PRD; do not build anything.`,
    "",
    ...(said
      ? [
          `The owner's own words, said ${prdWhen(input.saidAt)}. Quote them in the PRD where the change is made, verbatim, with that time:`,
          quote(input.words),
          "",
        ]
      : []),
    input.keptPrivate
      ? "Make it a new version: raise the number on the version line, say there in a few words what changed, and write the line for PRD-CHANGES.md, with the time. Change what the words ask and what follows from them, nothing else; where they leave something open, add a decision with your recommendation instead of deciding it."
      : "Make it a new version: keep the earlier file beside it under versions/, raise the number on the version line and say there in a few words what changed, and add one line to PRD-CHANGES.md (newest first), with the time. Change what the words ask and what follows from them, nothing else; where they leave something open, add a decision with your recommendation instead of deciding it.",
    "",
    "Keep the shape the PRD page reads:",
    SHAPE,
    "",
    input.keptPrivate
      ? "This PRD is private and is not in the repository. Do not commit, push or put any of its text in a branch, a pull request or an issue. If you cannot read it here, say so and stop. Answer with the new text of each part that changes, with the heading it stands under, so the owner can put it in the file."
      : `Open a draft pull request into ${input.batchBranch} with only the PRD's files, titled "[PRD] ${input.slug}: <what changed>". Do not merge it.`,
  ].join("\n");
}
