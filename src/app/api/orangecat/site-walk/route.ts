/**
 * POST /api/orangecat/site-walk — a person's OrangeCat bot walks a live site
 * in Loki's browser and gets back, per page, what is wrong with it.
 *
 * The QA half of Cat Bot (OrangeCat docs/PARITY.md, plan step 1). The same
 * signed rail and the same account rule as /api/orangecat/feedback: the
 * caller is the Loki account linked to the OrangeCat actor in the body, and
 * an actor with no linked account walks nothing. The walk itself is
 * lib/site-walk: a few pages at phone size, facts only, private network
 * refused.
 *
 * Read-only: it opens public pages and files nothing. A bot files what it
 * found through the feedback door.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { APP_URL } from "@/config/brand";
import { saveShot, shotUrl } from "@/lib/bot-shots";
import { getUserByOrangeCatActorId } from "@/db/queries/users";
import { isFreshIssuedAt } from "@/lib/integrations/orangecat-actor-status";
import { readSignedOrangeCatBody } from "@/lib/integrations/orangecat-webhook";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseWalk, runWalk } from "@/lib/site-walk";

export const dynamic = "force-dynamic";
/** Three pages, forty seconds each at the outside. */
export const maxDuration = 150;

const FIRST_CHECK_WINDOW_MS = 3_600_000;
const FIRST_CHECKS_PER_ACTOR = 2;
const FIRST_CHECKS_ACROSS_ACTORS = 10;

const Body = z
  .object({
    actorId: z.string().uuid(),
    issuedAt: z.string().datetime(),
    steps: z.array(z.unknown()).max(20),
    /** Leave the pictures out: words only. */
    screenshots: z.boolean().optional(),
  })
  .strict();

export async function POST(req: NextRequest) {
  const dataOrResp = await readSignedOrangeCatBody(req, Body, "site walk not configured");
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const data = dataOrResp;

  // Signed, but with no nonce: without this a captured request replays forever.
  if (!isFreshIssuedAt(data.issuedAt)) {
    return NextResponse.json({ error: "stale request" }, { status: 401 });
  }

  try {
    const user = await getUserByOrangeCatActorId(data.actorId);
    const firstCheck = !user;
    if (firstCheck && process.env.LOKI_FIRST_SITE_CHECK !== "1") {
      return NextResponse.json(
        {
          error: "no linked Loki account",
          detail:
            "This OrangeCat identity is not linked to a Loki account yet. Sign in to Loki with the same OrangeCat identity once, then try again.",
        },
        { status: 409 },
      );
    }
    const walk = parseWalk(data.steps);
    if (!walk.ok) {
      return NextResponse.json({ error: "bad walk", detail: walk.error }, { status: 400 });
    }
    if (firstCheck) {
      if (walk.steps.length !== 1) {
        return NextResponse.json(
          { error: "first check is one page", detail: "Send one public page to check first." },
          { status: 400 },
        );
      }
      if (
        !checkRateLimit(
          `first-site-check:${data.actorId}`,
          FIRST_CHECKS_PER_ACTOR,
          FIRST_CHECK_WINDOW_MS,
        ) ||
        !checkRateLimit("first-site-check:all", FIRST_CHECKS_ACROSS_ACTORS, FIRST_CHECK_WINDOW_MS)
      ) {
        return NextResponse.json(
          {
            error: "site check limit reached",
            detail: "This check is busy. Try again in an hour.",
          },
          { status: 429 },
        );
      }
    }
    const result = await runWalk(walk.steps);
    // A picture crosses the rail as an address a thread can show, never as bytes.
    const steps = await Promise.all(
      result.steps.map(async ({ screenshot, ...rest }) => {
        const token = screenshot && data.screenshots !== false ? await saveShot(screenshot) : null;
        return { ...rest, ...(token ? { screenshotUrl: shotUrl(APP_URL, token) } : {}) };
      }),
    );
    return NextResponse.json(
      { ok: true, passed: result.ok, viewport: result.viewport, steps },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[orangecat/site-walk] failed:", (err as Error).message);
    return NextResponse.json({ error: "site walk failed" }, { status: 500 });
  }
}
