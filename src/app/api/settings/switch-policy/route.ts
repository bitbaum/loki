import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { parseSwitchPolicy } from "@/lib/switch-policy";
import { readSwitchPolicy, writeSwitchPolicy } from "@/lib/machines/switch-policy-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const policy = await readSwitchPolicy(userId);
  return NextResponse.json({ ok: true, policy }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { policy?: unknown } | null;
  const policy = await writeSwitchPolicy(userId, parseSwitchPolicy(body?.policy));
  return NextResponse.json({ ok: true, policy });
}
