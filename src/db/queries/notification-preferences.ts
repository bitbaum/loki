import { and, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { notificationPreferences, type DigestCadence } from "@/db/schema/notification-preferences";
import { users } from "@/db/schema/users";
import type { MailList } from "@/config/mail-lists";
import { DAY_MS, HOUR_MS } from "@/lib/constants/time";

export async function getNotificationPreferences(userId: string) {
  const [row] = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function upsertNotificationPreferences(
  userId: string,
  patch: { emailDigestCadence: DigestCadence },
) {
  const existing = await getNotificationPreferences(userId);
  const now = new Date();
  if (existing) {
    await db
      .update(notificationPreferences)
      .set({
        emailDigestCadence: patch.emailDigestCadence,
        updatedAt: now,
      })
      .where(eq(notificationPreferences.userId, userId));
    return;
  }
  await db.insert(notificationPreferences).values({
    userId,
    emailDigestCadence: patch.emailDigestCadence,
    createdAt: now,
    updatedAt: now,
  });
}

// Cadence-to-minimum-interval mapping for the "is this user due for a send?"
// check. Slight under-shoot on the longer cadences (6.5d / 29d) so a clock-
// drifted cron run still picks up users at the rate they asked for.
const MIN_INTERVAL_MS: Record<Exclude<DigestCadence, "none">, number> = {
  daily: 23 * HOUR_MS,
  weekly: 6.5 * DAY_MS,
  monthly: 29 * DAY_MS,
};

export type DueDigestRow = {
  userId: string;
  email: string;
  cadence: Exclude<DigestCadence, "none">;
};

// Find users due for a digest email — opted in (cadence != "none") AND
// (never sent OR sent longer than the cadence interval ago). Joined with
// users so the cron has the email address ready.
export async function getUsersDueForDigest(now: Date): Promise<DueDigestRow[]> {
  const cutoffs = {
    daily: new Date(now.getTime() - MIN_INTERVAL_MS.daily),
    weekly: new Date(now.getTime() - MIN_INTERVAL_MS.weekly),
    monthly: new Date(now.getTime() - MIN_INTERVAL_MS.monthly),
  };

  const rows = await db
    .select({
      userId: notificationPreferences.userId,
      email: users.email,
      cadence: notificationPreferences.emailDigestCadence,
      lastSent: notificationPreferences.lastDigestSentAt,
    })
    .from(notificationPreferences)
    .innerJoin(users, eq(users.id, notificationPreferences.userId))
    .where(
      or(
        and(
          eq(notificationPreferences.emailDigestCadence, "daily"),
          or(
            isNull(notificationPreferences.lastDigestSentAt),
            lt(notificationPreferences.lastDigestSentAt, cutoffs.daily),
          ),
        ),
        and(
          eq(notificationPreferences.emailDigestCadence, "weekly"),
          or(
            isNull(notificationPreferences.lastDigestSentAt),
            lt(notificationPreferences.lastDigestSentAt, cutoffs.weekly),
          ),
        ),
        and(
          eq(notificationPreferences.emailDigestCadence, "monthly"),
          or(
            isNull(notificationPreferences.lastDigestSentAt),
            lt(notificationPreferences.lastDigestSentAt, cutoffs.monthly),
          ),
        ),
      ),
    );

  return rows
    .filter(
      (r): r is typeof r & { email: string; cadence: Exclude<DigestCadence, "none"> } =>
        Boolean(r.email) && r.cadence !== "none",
    )
    .map((r) => ({ userId: r.userId, email: r.email, cadence: r.cadence }));
}

export async function markDigestSent(userId: string, sentAt: Date) {
  await db
    .update(notificationPreferences)
    .set({ lastDigestSentAt: sentAt, updatedAt: sentAt })
    .where(eq(notificationPreferences.userId, userId));
}

/** Stop one kind of mail for one person. The digest keeps its own setting. */
export async function stopMailList(userId: string, list: MailList): Promise<void> {
  if (list === "digest")
    return upsertNotificationPreferences(userId, { emailDigestCadence: "none" });
  await setMailLists(userId, { [list]: false });
}

/** Turn kinds of mail on (true) or off (false); the ones not named stay. */
export async function setMailLists(
  userId: string,
  change: Partial<Record<Exclude<MailList, "digest">, boolean>>,
): Promise<void> {
  const off = Object.fromEntries(
    Object.entries(change)
      .filter(([, on]) => on === false)
      .map(([list]) => [list, true as const]),
  );
  const on = Object.entries(change)
    .filter(([, value]) => value === true)
    .map(([list]) => list);
  let next = sql`${notificationPreferences.mailOff} || ${JSON.stringify(off)}::jsonb`;
  for (const list of on) next = sql`(${next}) - ${list}::text`;
  const now = new Date();
  await db
    .insert(notificationPreferences)
    .values({ userId, mailOff: off })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { mailOff: next, updatedAt: now },
    });
}

/** Take today's "a session needs you" mail, or false when it already went out. */
export async function claimSessionMail(userId: string, now = new Date()): Promise<boolean> {
  const rows = await db
    .insert(notificationPreferences)
    .values({ userId, sessionMailSentAt: now })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { sessionMailSentAt: now },
      setWhere: or(
        isNull(notificationPreferences.sessionMailSentAt),
        lt(notificationPreferences.sessionMailSentAt, new Date(now.getTime() - DAY_MS)),
      ),
    })
    .returning({ userId: notificationPreferences.userId });
  return rows.length > 0;
}

/** Take the "ends soon" mail for the pass that ends then, or false when it went out. */
export async function claimPassEndingMail(userId: string, endsAt: Date): Promise<boolean> {
  const rows = await db
    .insert(notificationPreferences)
    .values({ userId, passEndingMailFor: endsAt })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { passEndingMailFor: endsAt },
      setWhere: or(
        isNull(notificationPreferences.passEndingMailFor),
        ne(notificationPreferences.passEndingMailFor, endsAt),
      ),
    })
    .returning({ userId: notificationPreferences.userId });
  return rows.length > 0;
}
