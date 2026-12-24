import { NextRequest, NextResponse } from "next/server";
import { stopMailList } from "@/db/queries/notification-preferences";
import { readUnsubscribe } from "@/lib/mail/unsubscribe";

/**
 * POST /api/unsubscribe?token=…: the mail program's own "Unsubscribe" button
 * (RFC 8058) and the button on /unsubscribe. The signed token is the whole
 * permission, and all it can do is turn one kind of mail off. A GET changes
 * nothing: mail scanners open every link.
 */
export async function POST(req: NextRequest) {
  const subject = readUnsubscribe(req.nextUrl.searchParams.get("token"));
  if (!subject) {
    return NextResponse.json(
      { error: "This link is not complete. Open it again from the mail." },
      { status: 400 },
    );
  }
  await stopMailList(subject.userId, subject.list);
  return NextResponse.json({ ok: true });
}
