/**
 * One inbox gets only so many account mails an hour, whoever asks; another
 * person's inbox is not affected, and the counter never holds an address.
 * Run: npx tsx scripts/test/account-mail-allowance.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

async function main() {
  const { ACCOUNT_MAILS_PER_HOUR, mayMail } = await import("@/lib/auth/mail-allowance");
  const counts = new Map<string, number>();
  const hit = async (key: string, limit: number) => {
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return n <= limit;
  };
  for (let i = 0; i < ACCOUNT_MAILS_PER_HOUR; i++)
    assert.equal(await mayMail("reset", "anna@example.com", hit), true);
  assert.equal(await mayMail("reset", " Anna@Example.com ", hit), false, "the same inbox");
  assert.equal(await mayMail("reset", "ben@example.com", hit), true, "somebody else's");
  assert.equal(await mayMail("verify", "anna@example.com", hit), true, "another kind of mail");
  for (const key of counts.keys()) assert.doesNotMatch(key, /anna|ben|@/i);
  // A counter that is down never locks a person out of their account.
  assert.equal(
    await mayMail("reset", "anna@example.com", async () => {
      throw new Error("database down");
    }),
    true,
  );
  console.log("✓ account-mail-allowance");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
