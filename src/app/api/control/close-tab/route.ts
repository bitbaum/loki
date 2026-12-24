import { NextRequest, NextResponse } from "next/server";
import { enqueueTabCommand } from "@/db/queries/pending-commands";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { isShellTab } from "@/lib/shell-session";
import { forgetScreen } from "@/lib/sse-bus";
import { executionAccessErrorBody, resolveQueuedExecution } from "@/lib/execution-access";

const CloseTabBody = z.object({
  tab: z.string().trim().min(1).max(120),
  // The builder the operator is looking at. Without it the close was always
  // routed to the cloud builder, so closing a tab on "This computer" either
  // did nothing or hit a different machine's session of the same name.
  channel: z.enum(["cloud", "local"]).optional(),
  /** Put its uncommitted work on a branch first; if that fails it stays open. */
  saveWork: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const dataOrResp = await readJsonBody(req, CloseTabBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  const execution = await resolveQueuedExecution(userId, {
    defaultChannel: "cloud",
    requestedChannel: dataOrResp.channel ?? null,
  });
  if (!execution.ok) {
    return NextResponse.json(executionAccessErrorBody(execution), { status: execution.status });
  }
  // A shell is ended through /api/shell/close, which is operator-only and
  // audited; this route serves agent sessions.
  if (isShellTab(dataOrResp.tab)) {
    return NextResponse.json({ error: "Close a shell from the shell menu." }, { status: 400 });
  }
  if (!dataOrResp.saveWork) forgetScreen(userId, dataOrResp.tab);
  const commandId = await enqueueTabCommand(userId, "close_tab", {
    tab: dataOrResp.tab,
    ...(dataOrResp.saveWork ? { saveWork: true } : {}),
    ...(execution.channel ? { channel: execution.channel } : {}),
  });
  return NextResponse.json({
    ok: true,
    queued: true,
    commandId,
    runnerConnected: execution.runnerConnected,
  });
}
