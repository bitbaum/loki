import { NextRequest, NextResponse } from "next/server";
import { recordCommit, recordPrompt, recordPromptProgress } from "@/db/queries/prompt-trace";
import { getUserProjects } from "@/db/queries/user-projects";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { projectOfFolder } from "@/lib/prompts/project-of-folder";
import { PROMPT_TEXT_MAX } from "@/lib/prompts/read";
import { getApiUserId } from "@/lib/session";

const at = z.string().datetime({ offset: true });
const folder = z.string().min(1).max(500);
const Body = z.object({
  machine: z.string().max(120),
  /** Asked before anything is sent: which of these are one of my projects? */
  folders: z.array(folder).max(200).default([]),
  prompts: z
    .array(
      z.object({
        key: z.string().min(3).max(300),
        ref: z.string().regex(/^[0-9a-z]{0,8}$/),
        at,
        text: z.string().min(1).max(PROMPT_TEXT_MAX),
        sender: z.enum(["person", "agent", "loki"]),
        how: z.enum(["typed", "sent", "queued", "scheduled"]),
        tool: z.enum(["claude", "codex"]),
        sessionId: z.string().max(120),
        folder,
        branch: z.string().max(200).nullable(),
        items: z.array(z.string().max(12)).max(80),
      }),
    )
    .max(50)
    .default([]),
  progress: z
    .array(
      z.object({
        key: z.string().min(3).max(300),
        model: z.string().max(120).nullable(),
        outputTokens: z.number().int().min(0).max(1_000_000_000),
        lastAt: at.nullable(),
      }),
    )
    .max(100)
    .default([]),
  commits: z
    .array(
      z.object({
        sha: z.string().regex(/^[0-9a-f]{40,64}$/),
        at,
        subject: z.string().max(500),
        folder,
        branch: z.string().max(200).nullable(),
        prd: z.string().max(600),
        prompt: z.string().max(600),
      }),
    )
    .max(300)
    .default([]),
});

/**
 * POST /api/control/prompts — a machine's record of what its sessions were
 * asked and the commits they made (R138). Bearer token; only the account's
 * own projects are kept, and the machine asks which folders are before it
 * sends a word of what was said in them.
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  const projects = (await getUserProjects(userId)).map((p) => ({
    id: p.entityProjectId,
    name: p.name,
    dirPath: p.dirPath,
  }));
  const of = (path: string) => projectOfFolder(projects, path);
  for (const p of body.prompts) {
    const project = of(p.folder);
    if (project) await recordPrompt(userId, project, body.machine, p);
  }
  for (const p of body.progress) await recordPromptProgress(userId, p);
  for (const c of body.commits) {
    const project = of(c.folder);
    if (project) await recordCommit(userId, project, c);
  }
  return NextResponse.json({ ok: true, known: body.folders.filter((f) => of(f)) });
}
