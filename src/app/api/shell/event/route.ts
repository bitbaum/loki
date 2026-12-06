/**
 * POST /api/shell/event — the BUILDER reports a shell it started or ended
 * (who ran it is the web side's record; this is the machine's: which host, how
 * it exited). Runner-token auth. Carries no content: a host name and an exit
 * code at most. Informational — the open and close rows written by the web
 * routes are the authoritative ones, because a bearer token is also something
 * an agent on the box can hold. So a report is taken only for a shell this
 * account opened and that has not ended (src/lib/shell-event.ts); anything
 * else is a 404 with no detail.
 */
import { NextRequest, NextResponse } from "next/server";
import { z, readJsonBody } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { checkRateLimit } from "@/lib/rate-limit";
import { listShellAuditForTab, recordShellAudit } from "@/db/queries/shell-audit-events";
import { SHELL_EVENT_LIMIT, handleShellEvent } from "@/lib/shell-event";

const Body = z.object({
  tab: z.string().trim().min(1).max(40),
  event: z.enum(["started", "ended"]),
  channel: z.enum(BUILDER_CHANNELS),
  host: z.string().trim().max(120).optional(),
  user: z.string().trim().max(60).optional(),
  exitCode: z.number().int().nullable().optional(),
});

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const result = await handleShellEvent({
    userId,
    body,
    deps: {
      allow: (id) =>
        checkRateLimit(`shell-event:${id}`, SHELL_EVENT_LIMIT.limit, SHELL_EVENT_LIMIT.windowMs),
      listPrior: listShellAuditForTab,
      record: recordShellAudit,
    },
  });
  return NextResponse.json(result.json, { status: result.status });
}
