/** Loki's own browser looks at an item on the live site (R40, R49). No model. */
import { insertLiveCheck } from "@/db/queries/live-checks";
import { PICTURE_VIEWPORT, withLivePage } from "@/lib/feedback/page-picture";
import { WALK_STEP_DEADLINE_MS, judgePage, readFacts } from "@/lib/site-walk";
import type { LiveCheck, LiveStep } from "./rules";

const SIZES = [
  { name: "phone", viewport: { ...PICTURE_VIEWPORT }, on: "on a phone" },
  { name: "computer", viewport: { width: 1280, height: 800 }, on: "on a computer" },
] as const;

type Look = { problems: string[]; picture: string | null; unavailable?: true };

async function look(step: LiveStep, size: (typeof SIZES)[number], open: typeof withLivePage) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Look>((resolve) => {
    timer = setTimeout(
      () => resolve({ problems: [`${step.url} was not ready in time.`], picture: null }),
      WALK_STEP_DEADLINE_MS,
    );
  });
  const seen = open(step.url, { viewport: size.viewport }, async (live): Promise<Look> => {
    const problems = judgePage(await readFacts(live.page), step.expect, size.on);
    return { problems, picture: await live.shoot().catch(() => null) };
  }).then(
    (r): Look =>
      r.ok
        ? r.value
        : r.reason === "did-not-load"
          ? { problems: [`${step.url} did not load.`], picture: null }
          : { problems: [], picture: null, unavailable: true },
    (): Look => ({ problems: [`${step.url} could not be read.`], picture: null }),
  );
  try {
    return await Promise.race([seen, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Null: this server has no browser, so nothing was seen and nothing is kept. */
export async function runLiveCheck(
  input: {
    userId: string;
    projectId: string;
    slug: string;
    item: string;
    steps: LiveStep[];
    commit: string | null;
  },
  open: typeof withLivePage = withLivePage,
): Promise<LiveCheck | null> {
  const notes: string[] = [];
  const pictures: Record<"phone" | "computer", string | null> = { phone: null, computer: null };
  for (const step of input.steps) {
    for (const size of SIZES) {
      const seen = await look(step, size, open);
      if (seen.unavailable) return null;
      for (const p of seen.problems) if (!notes.includes(p)) notes.push(p);
      // The page with the problem is the picture to keep; else the first.
      if (seen.picture && (seen.problems.length > 0 || !pictures[size.name]))
        pictures[size.name] = seen.picture;
    }
  }
  return insertLiveCheck({
    ...input,
    ok: notes.length === 0,
    seenBy: "loki",
    notes: notes.slice(0, 10),
    phonePicture: pictures.phone,
    computerPicture: pictures.computer,
  });
}
