/**
 * POST /api/orangecat/telegram-reply — the Cat's answer to a message the
 * person sent from their linked Telegram chat (lib/telegram/cat-bridge.ts).
 *
 * OrangeCat signs `{ actorId, text, conversationUrl, issuedAt }` on the shared
 * ORANGECAT_WEBHOOK_SECRET rail when the Cat answers a message that came from
 * Telegram (orangecat `src/services/loki/telegram-reply.ts`). Loki finds the
 * account that signed in with that actor and sends the answer to THEIR linked
 * chat — the chat id is looked up from their own link, never taken from the
 * body — with one button back to the conversation. A conversational answer
 * the person is waiting for, so it goes straight to their chat
 * (sendToLinkedChat), not through the notice gateway's caps and quiet nights.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ORANGECAT_API_ORIGIN, ORANGECAT_PUBLIC_ORIGIN } from "@/config/orangecat";
import { getUserByOrangeCatActorId } from "@/db/queries/users";
import { isFreshIssuedAt } from "@/lib/integrations/orangecat-actor-status";
import { readSignedOrangeCatBody } from "@/lib/integrations/orangecat-webhook";
import { shapeCatReply } from "@/lib/telegram/cat-bridge";
import { registeredProjectDomains } from "@/lib/project-domains";
import { sendToLinkedChat } from "@/lib/telegram/send-to-person";

const Body = z.object({
  actorId: z.string().uuid(),
  text: z.string().min(1).max(20_000),
  conversationUrl: z.string().url(),
  issuedAt: z.string().datetime(),
});

/** OrangeCat's own hosts: a button from this route opens one of them, or a registered project domain. */
const ORANGECAT_HOSTS = [
  ...new Set(
    [ORANGECAT_PUBLIC_ORIGIN, ORANGECAT_API_ORIGIN].map((o) =>
      new URL(o).hostname.replace(/^www\./, ""),
    ),
  ),
];

export async function POST(req: NextRequest) {
  const body = await readSignedOrangeCatBody(req, Body, "telegram-reply not configured");
  if (body instanceof NextResponse) return body;
  if (!isFreshIssuedAt(body.issuedAt)) {
    return NextResponse.json({ error: "request expired" }, { status: 401 });
  }
  const reply = shapeCatReply(body, ORANGECAT_HOSTS, await registeredProjectDomains());
  if (!reply) {
    return NextResponse.json(
      { error: "conversationUrl is not an OrangeCat or project page" },
      { status: 400 },
    );
  }
  const user = await getUserByOrangeCatActorId(body.actorId);
  if (!user) return NextResponse.json({ error: "no Loki account for this actor" }, { status: 404 });
  const sent = await sendToLinkedChat(user.id, reply.text, {
    buttons: reply.buttons,
    silent: false,
  });
  if (!sent.ok) {
    return NextResponse.json({ error: sent.error ?? "not delivered" }, { status: 409 });
  }
  return NextResponse.json({ ok: true, messageId: sent.messageId ?? null });
}
