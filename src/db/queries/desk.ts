/** A person's devices and what they keep about each session (lib/desk/rules). */
import { and, desc, eq, gt, isNotNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { sessionDesk, viewingDevices, type ViewingDeviceRow } from "@/db/schema";
import {
  DRAFT_MAX,
  GO_KEPT_MS,
  WINDOWS_MAX,
  openWindows,
  type DeskGo,
  type DeskWindow,
} from "@/lib/desk/rules";
import { containsSecret } from "@/lib/secret-redact";

type Channel = "cloud" | "local";
const mine = (userId: string, deviceId: string) =>
  and(eq(viewingDevices.userId, userId), eq(viewingDevices.deviceId, deviceId));
const session = (userId: string, channel: Channel, tab: string) =>
  and(eq(sessionDesk.userId, userId), eq(sessionDesk.channel, channel), eq(sessionDesk.tab, tab));

export async function listViewingDevices(userId: string): Promise<ViewingDeviceRow[]> {
  return db
    .select()
    .from(viewingDevices)
    .where(eq(viewingDevices.userId, userId))
    .orderBy(desc(viewingDevices.lastSeenAt))
    .limit(50);
}

/**
 * A window says it is open. What was sent to this device is handed over once,
 * to the window it names or to the first one on screen.
 */
export async function seeWindow(input: {
  userId: string;
  deviceId: string;
  kind: string;
  label: string;
  windowId: string;
  /** Null: the window closed. */
  window: Omit<DeskWindow, "since"> | null;
  pushEndpoint?: string | null;
  now: Date;
}): Promise<DeskGo | null> {
  const { userId, deviceId, kind, label, windowId, window, pushEndpoint, now } = input;
  return db.transaction(async (tx) => {
    const [had] = await tx
      .select()
      .from(viewingDevices)
      .where(mine(userId, deviceId))
      .for("update");
    const windows: Record<string, DeskWindow> = {};
    for (const { id, ...w } of openWindows(had?.windows ?? {}, now.getTime()).slice(0, WINDOWS_MAX))
      if (id !== windowId) windows[id] = w;
    if (window) {
      const before = had?.windows[windowId];
      const same =
        before?.showing?.tab === window.showing?.tab &&
        before?.showing?.source === window.showing?.source;
      windows[windowId] = { ...window, since: before && same ? before.since : window.seenAt };
    }
    const sent = had?.go ?? null;
    const go = sent && now.getTime() - Date.parse(sent.at) < GO_KEPT_MS ? sent : null;
    const named = go?.window && windows[go.window] ? go.window : null;
    const take = go && window?.visible && (named ? named === windowId : true) ? go : null;
    const seen = {
      kind,
      label,
      windows,
      go: take ? null : go,
      lastSeenAt: now,
      ...(pushEndpoint === undefined ? {} : { pushEndpoint }),
    };
    await tx
      .insert(viewingDevices)
      .values({ userId, deviceId, firstSeenAt: now, ...seen })
      .onConflictDoUpdate({ target: [viewingDevices.userId, viewingDevices.deviceId], set: seen });
    return take;
  });
}

/** Null: that device is not this account's. */
export async function sendToDevice(
  userId: string,
  deviceId: string,
  go: DeskGo,
): Promise<ViewingDeviceRow | null> {
  const [row] = await db
    .update(viewingDevices)
    .set({ go })
    .where(mine(userId, deviceId))
    .returning();
  return row ?? null;
}

export async function nameDevice(
  userId: string,
  deviceId: string,
  name: string | null,
): Promise<boolean> {
  const rows = await db
    .update(viewingDevices)
    .set({ name })
    .where(mine(userId, deviceId))
    .returning({ id: viewingDevices.deviceId });
  return rows.length > 0;
}

export async function forgetDevice(userId: string, deviceId: string): Promise<boolean> {
  const rows = await db
    .delete(viewingDevices)
    .where(mine(userId, deviceId))
    .returning({ id: viewingDevices.deviceId });
  return rows.length > 0;
}

/** The names a person gave their sessions, by machine and tab. */
export async function sessionNames(
  userId: string,
): Promise<Record<Channel, Record<string, string>>> {
  const rows = await db
    .select({ channel: sessionDesk.channel, tab: sessionDesk.tab, name: sessionDesk.name })
    .from(sessionDesk)
    .where(and(eq(sessionDesk.userId, userId), isNotNull(sessionDesk.name)))
    .orderBy(desc(sessionDesk.updatedAt))
    .limit(500);
  const out: Record<Channel, Record<string, string>> = { cloud: {}, local: {} };
  for (const r of rows) if (r.name) out[r.channel][r.tab] = r.name;
  return out;
}

export async function nameSession(
  userId: string,
  channel: Channel,
  tab: string,
  name: string | null,
): Promise<void> {
  const set = { name, updatedAt: new Date() };
  await db
    .insert(sessionDesk)
    .values({ userId, channel, tab, ...set })
    .onConflictDoUpdate({
      target: [sessionDesk.userId, sessionDesk.channel, sessionDesk.tab],
      set,
    });
}

export async function sessionDraft(userId: string, channel: Channel, tab: string) {
  const [row] = await db
    .select({ text: sessionDesk.draft, rev: sessionDesk.draftRev, by: sessionDesk.draftBy })
    .from(sessionDesk)
    .where(and(session(userId, channel, tab), gt(sessionDesk.draftRev, 0)))
    .limit(1);
  return row ? { ...row, text: row.text ?? "" } : null;
}

/**
 * Keep the words typed for a session. `add` puts them after what is there
 * (words spoken into another device). Null: they look like they hold a
 * password or a key, or are too long, and stay on the device they were typed on.
 */
export async function keepSessionDraft(input: {
  userId: string;
  channel: Channel;
  tab: string;
  text: string;
  by: string;
  add?: boolean;
  /** The change the writer had seen. Words it had not seen are not replaced. */
  after?: number;
}): Promise<{ rev: number } | "newer" | null> {
  const { userId, channel, tab, text, by, add, after } = input;
  if (text.length > DRAFT_MAX || containsSecret(text)) return null;
  const now = new Date();
  const [row] = await db
    .insert(sessionDesk)
    .values({ userId, channel, tab, draft: text, draftRev: 1, draftBy: by, updatedAt: now })
    .onConflictDoUpdate({
      target: [sessionDesk.userId, sessionDesk.channel, sessionDesk.tab],
      set: {
        draft: add
          ? sql`right(ltrim(coalesce(${sessionDesk.draft}, '') || ' ' || ${text}::text), ${DRAFT_MAX})`
          : text,
        draftRev: sql`${sessionDesk.draftRev} + 1`,
        draftBy: by,
        updatedAt: now,
      },
      ...(add || after === undefined
        ? {}
        : {
            setWhere: or(
              lte(sessionDesk.draftRev, after),
              eq(sql`coalesce(${sessionDesk.draft}, '')`, ""),
            ),
          }),
    })
    .returning({ rev: sessionDesk.draftRev });
  return row ?? "newer";
}
