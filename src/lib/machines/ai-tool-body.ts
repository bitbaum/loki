import { z } from "zod";
import { SWITCHABLE_AI_TOOLS } from "@/config/machines";

/** The body of POST /api/machines/ai-tools. Server-side only. */
export const SetAiToolBody = z.object({
  tool: z.enum(SWITCHABLE_AI_TOOLS),
  on: z.boolean(),
});

/** The body of POST /api/machines/hetzner. Server-side only. */
export const SaveHetznerKeyBody = z.object({
  // Hetzner Cloud API tokens are 64 characters; allow some room, never a page.
  key: z.string().trim().min(20).max(200),
});
