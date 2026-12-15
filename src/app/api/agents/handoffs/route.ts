import { isDemoUserId } from "@/lib/demo-guard";
import { and, desc, eq, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { agentMessages as m } from "@/db/schema/agent-messages";
import { getApiActor } from "@/lib/session";
import { workNote, workRow } from "@/lib/work-handoff";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const unauthorized = () => reply({ error: "Sign in to read work notes." }, 401);
export async function GET(req: Request) {
  const actor = await getApiActor();
  if (!actor) return unauthorized();
  if (await isDemoUserId(actor.userId))
    return reply({ error: "Unavailable in demo accounts." }, 403);
  const query = new URL(req.url).searchParams;
  const project = query.get("project");
  const cursor = query.get("before");
  // Server-issued ISO timestamps and message IDs give stable paging even on ties.
  const [time, key] = cursor?.split("|") ?? [];
  if (cursor && (!time || !key || key.length > 64 || !Number.isFinite(Date.parse(time))))
    return reply({ error: "Invalid cursor" }, 400);
  const rows = await db
    .select({ body: m.body, ts: m.ts, key: m.msgId })
    .from(m)
    .where(
      and(
        eq(m.userId, actor.userId),
        eq(m.type, "work"),
        project ? eq(m.re, project) : undefined,
        cursor ? or(lt(m.ts, time), and(eq(m.ts, time), lt(m.msgId, key))) : undefined,
      ),
    )
    .orderBy(desc(m.ts), desc(m.msgId))
    .limit(31);
  const entries = rows
    .slice(0, 30)
    .map((row) => ({ ...workNote.parse(JSON.parse(row.body)), at: row.ts }));
  return reply({ entries, next: rows.length > 30 ? rows[29].ts + "|" + rows[29].key : null });
}

export async function POST(req: Request) {
  const actor = await getApiActor();
  if (!actor) return unauthorized();
  if (await isDemoUserId(actor.userId))
    return reply({ error: "Unavailable in demo accounts." }, 403);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return reply({ error: "Expected JSON" }, 415);
  const parsed = workNote.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return reply({ error: "Check the fields and remove private or sensitive content." }, 400);
  const note = parsed.data;
  const row = workRow(actor.userId, note, new Date().toISOString());
  const inserted = await db
    .insert(m)
    .values(row)
    .onConflictDoNothing({ target: [m.userId, m.msgId] })
    .returning({ id: m.id });
  if (!inserted.length) {
    const [previous] = await db
      .select({ body: m.body })
      .from(m)
      .where(and(eq(m.userId, actor.userId), eq(m.msgId, row.msgId), eq(m.type, "work")));
    if (previous?.body !== row.body)
      return reply({ error: "This note ID is already in use." }, 409);
  }
  return reply({ ok: true, id: note.id }, inserted.length ? 201 : 200);
}
