import { NextRequest, NextResponse } from "next/server";
import { keepSessionDraft, nameSession } from "@/db/queries/desk";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { DRAFT_MAX } from "@/lib/desk/rules";
import { getApiUserId } from "@/lib/session";

const Keep = z.object({
  channel: z.enum(BUILDER_CHANNELS),
  tab: z.string().trim().min(1).max(200),
  /** The person's own name for it; null goes back to its own. */
  name: z.string().trim().min(1).max(60).nullable().optional(),
  draft: z
    .object({
      text: z.string().max(DRAFT_MAX),
      by: z.string().uuid(),
      /** Put it after the words that are there, instead of in their place. */
      add: z.boolean().optional(),
      /** The change of the draft this device had seen. */
      after: z.number().int().min(0).optional(),
    })
    .optional(),
});

/**
 * PUT /api/v1/desk/session: keep the name or the unsent words of a session for
 * every device of the account. Nothing is sent to the session. `rev` counts
 * the draft's changes; null when the words were not kept: they look like they
 * hold a password or a key, or `newer`: another device wrote since.
 */
export async function PUT(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Keep);
  if (body instanceof NextResponse) return body;
  const { channel, tab, name, draft } = body;
  if (name !== undefined) await nameSession(userId, channel, tab, name);
  const kept = draft ? await keepSessionDraft({ userId, channel, tab, ...draft }) : null;
  if (kept === "newer") return jsonOk({ rev: null, newer: true });
  return jsonOk({ rev: kept?.rev ?? null });
}
