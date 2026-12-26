import { and, desc, eq, inArray, like, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { agentMessages as m } from "@/db/schema/agent-messages";
import {
  workNote,
  workRow,
  type WorkEntry,
  type WorkNote,
  type WorkPage,
} from "@/lib/work-handoff";

const PAGE = 30;
/** How far back a look for one plan item reads: the item is inside the body. */
const ITEM_SCAN = 200;

/** One page of the account's work notes, newest first. The one reader behind
 *  GET /api/agents/handoffs. */
export async function pageWorkNotes(
  userId: string,
  { project, before }: { project?: string | null; before?: { time: string; key: string } },
): Promise<WorkPage> {
  const rows = await db
    .select({ body: m.body, ts: m.ts, key: m.msgId })
    .from(m)
    .where(
      and(
        eq(m.userId, userId),
        eq(m.type, "work"),
        project ? eq(m.re, project) : undefined,
        before
          ? or(lt(m.ts, before.time), and(eq(m.ts, before.time), lt(m.msgId, before.key)))
          : undefined,
      ),
    )
    .orderBy(desc(m.ts), desc(m.msgId))
    .limit(PAGE + 1);
  return {
    entries: rows
      .slice(0, PAGE)
      .map((row) => ({ ...workNote.parse(JSON.parse(row.body)), at: row.ts })),
    next: rows.length > PAGE ? rows[PAGE - 1].ts + "|" + rows[PAGE - 1].key : null,
  };
}

/** More than this many decisions on one project are read a page at a time by nobody. */
const DECISIONS_MAX = 300;

/** Every decision filed under any of a project's names. The kind is asked of
 *  the database, so many updates never push an old decision out of sight. */
export async function decisionNotes(userId: string, keys: string[]): Promise<WorkEntry[]> {
  const lowered = [...new Set(keys.map((key) => key.trim().toLowerCase()).filter(Boolean))];
  if (lowered.length === 0) return [];
  const rows = await db
    .select({ body: m.body, ts: m.ts })
    .from(m)
    .where(
      and(
        eq(m.userId, userId),
        eq(m.type, "work"),
        inArray(sql`lower(${m.re})`, lowered),
        // Quotes inside a note's own words are escaped, so this is its kind.
        like(m.body, '%"kind":"decision"%'),
      ),
    )
    .orderBy(desc(m.ts), desc(m.msgId))
    .limit(DECISIONS_MAX);
  return rows.flatMap((row) => {
    const note = workNote.safeParse(JSON.parse(row.body));
    return note.success ? [{ ...note.data, at: row.ts }] : [];
  });
}

/** The newest notes filed under any of a project's names, or its plans' names. */
export async function newestWorkNotes(
  userId: string,
  { keys, item, limit }: { keys: string[]; item?: string; limit: number },
): Promise<WorkEntry[]> {
  const lowered = [...new Set(keys.map((key) => key.trim().toLowerCase()).filter(Boolean))];
  if (lowered.length === 0) return [];
  const rows = await db
    .select({ body: m.body, ts: m.ts })
    .from(m)
    .where(and(eq(m.userId, userId), eq(m.type, "work"), inArray(sql`lower(${m.re})`, lowered)))
    .orderBy(desc(m.ts), desc(m.msgId))
    .limit(item ? ITEM_SCAN : limit);
  return rows
    .flatMap((row) => {
      const note = workNote.safeParse(JSON.parse(row.body));
      return note.success ? [{ ...note.data, at: row.ts }] : [];
    })
    .filter((note) => !item || note.item?.toLowerCase() === item.toLowerCase())
    .slice(0, limit);
}

/** Keep one validated note. The same note twice is one note; the same id with
 *  other words is refused. */
export async function saveWorkNote(
  userId: string,
  note: WorkNote,
): Promise<"saved" | "already-saved" | "conflict"> {
  const row = workRow(userId, note, new Date().toISOString());
  const inserted = await db
    .insert(m)
    .values(row)
    .onConflictDoNothing({ target: [m.userId, m.msgId] })
    .returning({ id: m.id });
  if (inserted.length) return "saved";
  const [previous] = await db
    .select({ body: m.body })
    .from(m)
    .where(and(eq(m.userId, userId), eq(m.msgId, row.msgId), eq(m.type, "work")));
  return previous?.body === row.body ? "already-saved" : "conflict";
}
