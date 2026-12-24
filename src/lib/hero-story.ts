/**
 * The story the landing's picture plays, as a list of frames
 * (components/public/ProductPicture.tsx draws one). Pure, so the order of
 * events is tested without a browser: a site never shows a page before the
 * step that built it is ticked, and "Changing it now" is only there while it
 * is true. The last frame is the finished picture: it is what a page without
 * JavaScript, and a person who asked for less motion, sees.
 */
export const HERO_SAID = "A website for my bakery, with opening hours and a map";
export const HERO_ASKED = "Make the opening hours bigger";
export const HERO_STEPS = [
  "Project set up",
  "Pages built",
  "Checked on a phone",
  "Online",
] as const;

export type HeroFrame = {
  /** Words of the first sentence that are there. */
  said: number;
  /** Steps that are done; the site grows with them. */
  steps: number;
  /** Words of the change that are there. */
  asked: number;
  change: "none" | "working" | "done";
  /** What is happening, in a sentence under the picture. */
  now: string;
  /** How long the frame stays. */
  ms: number;
};

const WORD_MS = 170;
const words = (text: string) => text.split(" ").length;

function build(): HeroFrame[] {
  const frames: HeroFrame[] = [];
  const said = words(HERO_SAID);
  const asked = words(HERO_ASKED);
  const base = { said, steps: 0, asked: 0, change: "none" as const };
  for (let n = 1; n <= said; n++) {
    frames.push({
      ...base,
      said: n,
      now: "You say what you want.",
      ms: n === said ? 900 : WORD_MS,
    });
  }
  const steps = [
    "Loki sets up the project.",
    "It builds the pages.",
    "It checks them on a phone.",
    "The site is online.",
  ];
  steps.forEach((now, i) => frames.push({ ...base, steps: i + 1, now, ms: 1400 }));
  const built = { ...base, steps: HERO_STEPS.length };
  for (let n = 1; n <= asked; n++) {
    frames.push({
      ...built,
      asked: n,
      now: "You ask for a change on the site itself.",
      ms: n === asked ? 900 : WORD_MS,
    });
  }
  frames.push({ ...built, asked, change: "working", now: "Loki changes it.", ms: 1900 });
  frames.push({ ...built, asked, change: "done", now: "The change is online.", ms: 4000 });
  return frames;
}

export const HERO_FRAMES: readonly HeroFrame[] = build();
export const HERO_LAST = HERO_FRAMES.length - 1;

/** The frame after this one; after the last it starts again. */
export const nextHeroFrame = (at: number) => (at >= HERO_LAST ? 0 : at + 1);
