/**
 * Seed the laptop walk's person in loki_remote_test only.
 * Prints the email. The password is the one passed in, never a production secret.
 *
 *   DATABASE_URL=postgresql://127.0.0.1:5432/loki_remote_test \
 *     npx tsx scripts/dev/seed-remote-laptop-user.ts <email> <password>
 */
import { hashPassword } from "../../src/lib/password";

const email = process.argv[2] ?? "";
const password = process.argv[3] ?? "";
const url = process.env.DATABASE_URL ?? "";

if (!email.includes("@") || password.length < 1) {
  console.error("Need an email and a password.");
  process.exit(1);
}
if (!/\/loki_remote_test(?:\?|$)/.test(url) || !/127\.0\.0\.1|localhost/.test(url)) {
  console.error("DATABASE_URL must be localhost loki_remote_test.");
  process.exit(1);
}

async function main() {
  const { db } = await import("../../src/db");
  const { users, authUsers, authAccounts } = await import("../../src/db/schema");
  const passwordHash = await hashPassword(password);
  const [row] = await db
    .insert(users)
    .values({ email, name: "Laptop walk", passwordHash, emailVerified: new Date() })
    .returning({ id: users.id });
  if (!row) throw new Error("The test person was not created.");
  await db.insert(authUsers).values({
    id: row.id,
    name: "Laptop walk",
    email,
    emailVerified: true,
  });
  await db.insert(authAccounts).values({
    id: `laptop-credential:${row.id}`,
    accountId: row.id,
    providerId: "credential",
    userId: row.id,
    password: passwordHash,
  });
  console.log(email);
}

void main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
