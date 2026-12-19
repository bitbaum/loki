import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getInFlight } from "@/lib/in-flight/collect";

// Every change between written and live, for the signed-in person only.
// `?fresh=1` asks for a re-read; collect.ts still refuses more than one every
// 15 s, so a button-masher cannot spend the person's GitHub budget.
export async function GET(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const fresh = req.nextUrl.searchParams.get("fresh") === "1";
    const data = await getInFlight(userId, { fresh });
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[in-flight] collect failed:", e);
    return NextResponse.json({ error: "Could not read what is in flight" }, { status: 502 });
  }
}
