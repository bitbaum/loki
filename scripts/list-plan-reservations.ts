/**
 * List current checkout reservations for the operator handling launch follow-up.
 * Run with the intended DATABASE_URL: pnpm exec tsx scripts/list-plan-reservations.ts
 * Output contains customer contact details. Keep it private.
 */
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { planReservations } from "@/db/schema/plan-reservations";
import { users } from "@/db/schema/users";

async function main() {
  const reservations = await db
    .select({
      userId: users.id,
      email: users.email,
      plan: planReservations.plan,
      reservedAt: planReservations.updatedAt,
    })
    .from(planReservations)
    .innerJoin(users, eq(users.id, planReservations.userId))
    .orderBy(asc(planReservations.updatedAt));

  console.log(JSON.stringify(reservations, null, 2));
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
