import { isDemoUserId } from "@/lib/demo-guard";
import { pageWorkNotes, saveWorkNote } from "@/db/queries/work-notes";
import { getApiActor } from "@/lib/session";
import { workNote } from "@/lib/work-handoff";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const unauthorized = () => reply({ error: "Sign in to read work notes." }, 401);
export async function GET(req: Request) {
  const actor = await getApiActor();
  if (!actor) return unauthorized();
  if (await isDemoUserId(actor.userId))
    return reply({ error: "Unavailable in demo accounts." }, 403);
  const query = new URL(req.url).searchParams;
  const cursor = query.get("before");
  // Server-issued ISO timestamps and message IDs give stable paging even on ties.
  const [time, key] = cursor?.split("|") ?? [];
  if (cursor && (!time || !key || key.length > 64 || !Number.isFinite(Date.parse(time))))
    return reply({ error: "Invalid cursor" }, 400);
  return reply(
    await pageWorkNotes(actor.userId, {
      project: query.get("project"),
      before: cursor ? { time, key } : undefined,
    }),
  );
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
  const saved = await saveWorkNote(actor.userId, parsed.data);
  if (saved === "conflict") return reply({ error: "This note ID is already in use." }, 409);
  return reply({ ok: true, id: parsed.data.id }, saved === "saved" ? 201 : 200);
}
