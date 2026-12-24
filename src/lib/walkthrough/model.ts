/**
 * A walkthrough: what a person comes to do, shown before it is built.
 *
 * It sits beside a project's PRD. The PRD says what must be true; the
 * walkthrough shows it: one path per thing a person wants, each with its
 * steps, why every step exists, and the screen drawn from data. Because a
 * screen is data and not a picture, a comment can change it and the person
 * watches it change.
 *
 * Pure: the shape, its limits and small helpers. No I/O here.
 */
import { z } from "zod";

const short = (max: number) => z.string().trim().min(1).max(max);

export const TONES = ["good", "warn", "bad", "muted"] as const;
export type Tone = (typeof TONES)[number];
const tone = z.enum(TONES).optional();

/**
 * Where a measured number on a block comes from (R953). A number without one is
 * drawn with the word "example" beside it (figures.ts), so none is unmarked.
 */
const source = z
  .object({
    /** What was counted, in words: "Runs on GitHub, this repository". */
    what: short(160),
    /** Over which time: "8 to 15 December 2026". */
    period: short(60),
    /** The day it was read. */
    readAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Where to look at it: a page of the product or a web address. */
    href: z
      .string()
      .max(500)
      .regex(/^(?:https:\/\/|\/(?![/\\]))/)
      .optional(),
  })
  .optional();
export type NumberSource = NonNullable<z.infer<typeof source>>;

/** What a screen is made of. Small on purpose: a mock-up, not a page builder. */
const leaf = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("title"), text: short(80), source }),
  z.object({ kind: z.literal("big"), text: short(120), source }),
  z.object({ kind: z.literal("text"), text: short(400), tone, source }),
  z.object({ kind: z.literal("code"), text: short(60), source }),
  z.object({
    kind: z.literal("tabs"),
    items: z.array(short(24)).min(2).max(5),
    active: z.number().int().min(0).max(4),
  }),
  z.object({
    kind: z.literal("row"),
    label: short(80),
    value: short(40).optional(),
    tone,
    action: short(30).optional(),
    source,
  }),
  z.object({
    kind: z.literal("button"),
    label: short(40),
    style: z.enum(["primary", "accent", "plain"]).optional(),
  }),
  z.object({
    kind: z.literal("choice"),
    label: short(60),
    detail: short(160).optional(),
    selected: z.boolean().optional(),
    source,
  }),
  z.object({ kind: z.literal("switch"), label: short(80), on: z.boolean() }),
]);
export type Leaf = z.infer<typeof leaf>;

const card = z.object({
  kind: z.literal("card"),
  /** The one thing on the screen that needs the eye. */
  emphasis: z.boolean().optional(),
  blocks: z.array(leaf).min(1).max(8),
});
export const BlockSchema = z.union([leaf, card]);
export type Block = z.infer<typeof BlockSchema>;

export const ScreenSchema = z.object({
  blocks: z.array(BlockSchema).min(1).max(12),
});
export type Screen = z.infer<typeof ScreenSchema>;

/**
 * "built" and "building" are never typed in a file: the plan page sets them
 * from the PRD item's evidence (state.ts). A file says "live", "built-off" or
 * "proposal", and only for a path that names no item; a path that names one
 * may leave the word out.
 */
export const PATH_STATUSES = ["live", "built", "building", "built-off", "proposal"] as const;
export type PathStatus = (typeof PATH_STATUSES)[number];

export const PathSchema = z.object({
  /** Stable, so a comment and a build request keep pointing at the same path. */
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/),
  title: short(80),
  status: z.enum(PATH_STATUSES).default("proposal"),
  /** What the person wants, in their words. */
  want: short(400),
  steps: z
    .array(z.object({ does: short(120), why: short(300) }))
    .min(1)
    .max(8),
  /** What was taken away so nobody reads or presses in vain. */
  removed: z.array(short(300)).max(4).optional(),
  /** The one open decision for the owner, if there is one. */
  ask: short(400).optional(),
  phone: ScreenSchema,
  /** The same moment on a wide screen. Optional: many paths differ only in width. */
  desktop: ScreenSchema.optional(),
  /** A PRD item this path delivers, e.g. "R926". */
  item: z
    .string()
    .regex(/^R\d{1,4}$/)
    .optional(),
});
export type WalkPath = z.infer<typeof PathSchema>;

export const WalkthroughSchema = z
  .object({
    title: short(100),
    intro: short(500),
    paths: z.array(PathSchema).min(1).max(20),
  })
  .refine((w) => new Set(w.paths.map((p) => p.id)).size === w.paths.length, {
    message: "Two paths share an id.",
  });
export type Walkthrough = z.infer<typeof WalkthroughSchema>;

export const STATUS_LABEL: Record<PathStatus, string> = {
  live: "Works today",
  built: "Built, proof missing",
  building: "Being built",
  "built-off": "Built, switched off",
  proposal: "Not built",
};

/** How many paths a person can use today, for the one line at the top. */
export function tally(w: Walkthrough): Record<PathStatus, number> {
  const t: Record<PathStatus, number> = {
    live: 0,
    built: 0,
    building: 0,
    "built-off": 0,
    proposal: 0,
  };
  for (const p of w.paths) t[p.status] += 1;
  return t;
}

/**
 * Put a revised path in place of the one with the same id. The id and the
 * PRD item cannot be changed by a revision: they are what other things point
 * at. Returns null when the path is not in the walkthrough.
 */
export function replacePath(w: Walkthrough, next: WalkPath, id: string): Walkthrough | null {
  const i = w.paths.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const was = w.paths[i]!;
  const paths = [...w.paths];
  paths[i] = { ...next, id: was.id, item: was.item };
  return { ...w, paths };
}

/** Which parts of a path a revision changed, in words, for "what changed". */
export function changedParts(was: WalkPath, now: WalkPath): string[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const parts: string[] = [];
  if (was.title !== now.title || was.want !== now.want) parts.push("the wording");
  if (!same(was.steps, now.steps)) parts.push("the steps");
  if (!same(was.phone, now.phone)) parts.push("the phone screen");
  if (!same(was.desktop, now.desktop)) parts.push("the wide screen");
  if (!same(was.removed, now.removed) || was.ask !== now.ask) parts.push("the notes");
  return parts;
}
