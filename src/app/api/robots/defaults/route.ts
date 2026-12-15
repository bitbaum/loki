import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { ensureDefaultVacuums } from "@/db/queries/robots";

export async function POST() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const robots = await ensureDefaultVacuums(userId);
  return NextResponse.json({ ok: true, robots });
}
