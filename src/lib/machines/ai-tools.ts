/**
 * Which of the switchable AI tools (config/machines SWITCHABLE_AI_TOOLS) a
 * person has turned on, kept on their own account (users.fleet_settings.
 * aiTools) — never in a file on the server, which every account would share.
 * Grok and Cursor stay off until they turn them on. Every other session tool
 * stays on until they turn it off. Grok is never auto-selected.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { SwitchableAiTool } from "@/config/machines";
import { aiToolsFromSettings } from "./ai-tools-rules";

export async function readAiTools(userId: string): Promise<SwitchableAiTool[]> {
  const [row] = await db
    .select({ settings: users.fleetSettings })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return aiToolsFromSettings(row?.settings);
}

export async function setAiTool(userId: string, tool: SwitchableAiTool, on: boolean) {
  await db
    .update(users)
    .set({
      fleetSettings: sql`jsonb_set(coalesce(${users.fleetSettings}, '{}'::jsonb) || jsonb_build_object('aiTools', coalesce(${users.fleetSettings}->'aiTools', '{}'::jsonb)), ${`{aiTools,${tool}}`}, ${on ? "true" : "false"}::jsonb, true)`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}
