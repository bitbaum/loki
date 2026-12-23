/**
 * One row per private page, from the navigation's own list, with what is in it
 * in plain nouns. /unlock and the Private area's first page both show these,
 * so they cannot name different places or different counts.
 */
import { PRIVATE_NAV_ITEMS } from "@/config/navigation";
import { getPrivateZoneStats } from "@/db/queries/private-zone-stats";

export type PrivateArea = {
  id: string;
  href: string;
  label: string;
  description: string;
  count?: number;
  unit?: string;
};

export async function privateAreas(userId: string): Promise<PrivateArea[]> {
  // Counts that could not be read are left out, never shown as 0.
  const stats = await getPrivateZoneStats(userId).catch(() => null);
  const facts: Record<string, { description: string; count?: number; unit?: string }> = {
    memory: {
      description: "What Loki remembers about people, projects and decisions.",
      count: stats?.memoryEntities,
      unit: "things",
    },
    people: {
      description: "Your private address book. Other people have their own.",
      count: stats?.people,
      unit: "contacts",
    },
    crew: { description: "People you ask to do what an agent cannot." },
    goals: { description: "Your personal goals.", count: stats?.goals, unit: "goals" },
    habits: { description: "Daily streaks.", count: stats?.habits, unit: "habits" },
    events: { description: "Deadlines and opportunities.", count: stats?.events, unit: "events" },
    money: {
      description: "Subscriptions, monthly spending and what you have promised to pay.",
      count: stats?.subscriptions,
      unit: "subscriptions",
    },
  };
  return PRIVATE_NAV_ITEMS.map((item) => ({
    id: item.id,
    href: item.href,
    label: item.label,
    ...(facts[item.id] ?? { description: item.description }),
  }));
}
