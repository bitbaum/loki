import { NextRequest, NextResponse } from "next/server";
import { PROJECT_BRIEF_MAX } from "@/config/project-brief";
import { NEW_HERE_COPY as C, NEW_HERE_LIMITS } from "@/config/new-here";
import { listMachines } from "@/db/queries/machines";
import { createUserProject } from "@/db/queries/user-projects";
import { ownFolderFor } from "@/lib/agent-execution/own-folder";
import { isUniqueViolation, readJsonBody, z } from "@/lib/api/route-helpers";
import { injectPrompt } from "@/lib/inject-core";
import { readAiTools } from "@/lib/machines/ai-tools";
import { newHereComputers, type NewHereComputer } from "@/lib/new-here";
import { firstTask } from "@/lib/new-here-words";
import { normalizeProjectName } from "@/lib/project-name";
import { projectRefusal } from "@/lib/project-room";
import { getSessionUserId } from "@/lib/session";

/**
 * Something new on a person's own computer. No repository is made and nothing
 * runs on Loki's machines: Loki Desktop makes the folder there
 * (agent-execution/own-folder) and their own AI tool builds in it. So it is
 * open to every account, unlike create-with-github.
 */
async function computersOf(userId: string): Promise<NewHereComputer[]> {
  const [rows, toolsOn] = await Promise.all([listMachines(userId), readAiTools(userId)]);
  return newHereComputers(rows, toolsOn, Date.now());
}

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ computers: await computersOf(userId) });
}

const Body = z.object({
  name: z.string().trim().min(1).max(NEW_HERE_LIMITS.nameMax),
  words: z.string().trim().min(NEW_HERE_LIMITS.wordsMin).max(PROJECT_BRIEF_MAX),
  computer: z.string().trim().min(1).max(200),
});

const refuse = (error: string, status = 409) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  const name = normalizeProjectName(body.name);
  const dirPath = ownFolderFor(name);
  if (!dirPath) return refuse(C.noName, 400);
  const full = await projectRefusal(userId);
  if (full) return refuse(full, 403);

  // Only a computer of this account's own is in the list at all.
  const computer = (await computersOf(userId)).find((c) => c.id === body.computer);
  if (!computer) return refuse(C.noComputer);
  if (!computer.online) return refuse(C.allOff(computer.name));
  if (!computer.current) return refuse(C.old(computer.name));
  if (!computer.tool) return refuse(C.noTool(computer.name));

  let projectId: string | null;
  try {
    const made = await createUserProject({
      userId,
      name,
      description: body.words,
      dirPath,
      builderPref: "local",
      machinePref: computer.id,
      agentPref: computer.tool,
    });
    projectId = made.entityProjectId;
  } catch (e) {
    if (isUniqueViolation(e)) return refuse(C.taken);
    throw e;
  }

  const sent = await injectPrompt(
    {
      tab: name,
      ...(projectId ? { projectId } : {}),
      customPrompt: firstTask(body.words),
      displayPrompt: body.words,
      title: body.name,
      adapter: computer.tool,
      notifyOnClose: true,
    },
    userId,
  );
  // The project stands either way: its page starts the work again.
  const error =
    sent.status >= 400 ? String(sent.body.error ?? "The work did not start. Try again.") : null;
  return NextResponse.json({ project: projectId, ...(error ? { error } : {}) }, { status: 201 });
}
