import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { loadPicture } from "@/lib/awareness/load";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, picture: await loadPicture(userId) });
}
