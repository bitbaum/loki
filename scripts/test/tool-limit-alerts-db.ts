/**
 * The limit alert against a real Postgres: raised once, not raised again after
 * the person closed it, taken down when the tool is back.
 * Needs TEST_DATABASE_URL (a scratch database); skipped without one.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.log("tool-limit-alerts-db: skipped (no TEST_DATABASE_URL)");
    return;
  }
  process.env.DATABASE_URL = url;
  const { db } = await import("@/db");
  const { alerts, users } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { alertToolLimits } = await import("@/lib/alerts/tool-limits");
  const userId = randomUUID();
  await db.insert(users).values({ id: userId, email: `${userId}@example.test` });
  const now = Date.now();
  const inventory = (used: number) =>
    [
      {
        id: "codex",
        label: "Codex",
        installed: true,
        probe: null,
        limits: {
          windows: [
            { used, minutes: 10_080, resetsAt: new Date(now + 3 * 86_400_000).toISOString() },
          ],
          readAt: new Date(now).toISOString(),
          source: "log",
        },
      },
    ] as unknown as Parameters<typeof alertToolLimits>[0]["inventory"];
  const tick = (used: number) =>
    alertToolLimits({ userId, machine: "cloud", inventory: inventory(used), now });
  const rows = () => db.select().from(alerts).where(eq(alerts.userId, userId));

  await tick(1);
  await tick(1);
  assert.equal((await rows()).length, 1, "raised once");
  await db.update(alerts).set({ dismissed: true }).where(eq(alerts.userId, userId));
  await tick(1);
  assert.equal((await rows()).length, 1, "closed by hand: not raised again");
  await db.update(alerts).set({ dismissed: false }).where(eq(alerts.userId, userId));
  await tick(0.1);
  assert.equal((await rows())[0]?.dismissed, true, "taken down when it is back");

  await db.delete(alerts).where(eq(alerts.userId, userId));
  await db.delete(users).where(eq(users.id, userId));
  console.log("tool-limit-alerts-db: ok");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
