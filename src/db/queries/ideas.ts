import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ideas, type IdeaRow } from "@/db/schema";
import { getUserProjects } from "@/db/queries/user-projects";
import type { Idea, IdeaLink, IdeaSource, IdeaStatus, IdeaStep, IdeaType } from "@/lib/ideas/rules";
import { projectMentionedIn } from "@/lib/project-mention";

const toIdea = ({ userId: _userId, createdAt, ...row }: IdeaRow): Idea => ({
  ...row,
  createdAt: createdAt.toISOString(),
});

export async function listIdeas(userId: string): Promise<Idea[]> {
  const rows = await db
    .select()
    .from(ideas)
    .where(eq(ideas.userId, userId))
    .orderBy(desc(ideas.createdAt))
    .limit(1000);
  return rows.map(toIdea);
}

/** Keep an idea. A project it names is set; one that is not clear stays open. */
export async function keepIdea(input: {
  userId: string;
  words: string;
  source: IdeaSource;
  projectId?: string | null;
  type?: IdeaType | null;
}): Promise<Idea> {
  const { userId, words, source, type = null } = input;
  let projectId = input.projectId ?? null;
  if (input.projectId === undefined) {
    const projects = await getUserProjects(userId).catch(() => []);
    const named = projectMentionedIn(
      words,
      projects.map((p) => p.name),
    );
    projectId = projects.find((p) => p.name === named)?.entityProjectId ?? null;
  }
  const [row] = await db
    .insert(ideas)
    .values({
      userId,
      words,
      source,
      projectId,
      type,
      history: [{ status: "captured", at: new Date().toISOString() }],
    })
    .returning();
  return toIdea(row!);
}

/** Null: not one of this account's ideas. */
export async function changeIdea(
  userId: string,
  id: string,
  change: {
    projectId?: string | null;
    type?: IdeaType | null;
    status?: IdeaStatus;
    reason?: string;
    link?: IdeaLink;
  },
): Promise<Idea | null> {
  const mine = and(eq(ideas.id, id), eq(ideas.userId, userId));
  return db.transaction(async (tx) => {
    const [had] = await tx.select().from(ideas).where(mine).for("update");
    if (!had) return null;
    const { projectId, type, status, reason, link } = change;
    const step: IdeaStep | null = status
      ? { status, at: new Date().toISOString(), ...(reason ? { reason } : {}) }
      : null;
    const [row] = await tx
      .update(ideas)
      .set({
        projectId: projectId === undefined ? had.projectId : projectId,
        type: type === undefined ? had.type : type,
        status: status ?? had.status,
        link: link ?? had.link,
        history: step ? [...had.history, step] : had.history,
      })
      .where(mine)
      .returning();
    return row ? toIdea(row) : null;
  });
}
