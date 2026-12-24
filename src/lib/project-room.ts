/**
 * How many more projects an account may add, and what it is told when none.
 *
 * One answer for every way a project comes into being (the form, the chat, an
 * import, a site, a handoff): a cap asked at one door only is no cap. The
 * operator is never limited.
 */
import { countActiveProjects } from "@/db/queries/user-projects";
import { getUserById } from "@/db/queries/users";
import type { Plan } from "@/db/schema/users";
import { isOperatorUser } from "@/lib/auth/operator";
import { getProjectLimit } from "@/lib/plan";

export type ProjectRoom = { left: number; refusal: string };

/** Pure: the room left on a plan with `current` active projects. */
export function roomOn(plan: Plan, current: number): ProjectRoom {
  const limit = getProjectLimit(plan);
  return {
    left: Math.max(0, limit - current),
    refusal: `Project limit reached (${limit} on ${plan} plan). Upgrade to add more.`,
  };
}

export async function projectRoom(userId: string): Promise<ProjectRoom> {
  const user = await getUserById(userId);
  if (!user) return { left: 0, refusal: "Sign in again to add a project." };
  if (isOperatorUser(user) || !Number.isFinite(getProjectLimit(user.plan)))
    return { left: Infinity, refusal: "" };
  return roomOn(user.plan, await countActiveProjects(userId));
}

/** The words to refuse one more project with, or null when there is room. */
export async function projectRefusal(userId: string): Promise<string | null> {
  const room = await projectRoom(userId);
  return room.left > 0 ? null : room.refusal;
}
