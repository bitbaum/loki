import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUserId } from "@/lib/session";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { listQueuedBuilds } from "@/db/queries/queued-builds";
import { takeOverQueuedProject } from "@/lib/kickoff/take-over";

/** Owner-only: projects saved for Loki to start, and the one-tap take-over. */
async function operatorOr401(): Promise<{ id: string } | NextResponse> {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await isFleetInfrastructureAllowed(userId))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return { id: userId };
}

export async function GET() {
  const op = await operatorOr401();
  if (op instanceof NextResponse) return op;
  return NextResponse.json({ ok: true, builds: await listQueuedBuilds() });
}

const Body = z.object({ projectId: z.string().uuid() });

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const op = await operatorOr401();
  if (op instanceof NextResponse) return op;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const result = await takeOverQueuedProject(op.id, parsed.data.projectId);
  return NextResponse.json(result, { status: result.ok ? 200 : result.status });
}
