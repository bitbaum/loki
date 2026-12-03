import { db } from "@/db";
import { sseTickets } from "@/db/schema";
import { lt } from "drizzle-orm";
import { SSE_TICKET_TTL_SECONDS, generateSseTicket, hashSseTicket } from "@/lib/sse-ticket";

/** Mint a ticket for `userId`; returns the plaintext once, stores only its hash. */
export async function mintSseTicket(userId: string): Promise<{ ticket: string; expiresAt: Date }> {
  const ticket = generateSseTicket();
  const expiresAt = new Date(Date.now() + SSE_TICKET_TTL_SECONDS * 1000);
  await db.insert(sseTickets).values({ ticketHash: hashSseTicket(ticket), userId, expiresAt });
  // Prune on mint: expired rows are dead weight and the table stays tiny.
  await db
    .delete(sseTickets)
    .where(lt(sseTickets.expiresAt, new Date()))
    .catch(() => {});
  return { ticket, expiresAt };
}
