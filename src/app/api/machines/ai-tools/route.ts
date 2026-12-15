import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { setAiTool } from "@/lib/machines/ai-tools";
import { SetAiToolBody } from "@/lib/machines/ai-tool-body";

/** POST /api/machines/ai-tools — turn Grok or Cursor on or off for this
 *  account (lib/machines/ai-tools). Nobody else's choice changes. */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, SetAiToolBody);
  if (body instanceof NextResponse) return body;
  await setAiTool(userId, body.tool, body.on);
  return jsonOk({});
}
