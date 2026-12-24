/**
 * The record of every prompt and what came of it (R138): written from the
 * machines' own logs, read by item and by project. Always one account's own.
 */
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns, promptHistory, workCommits, type WorkCommitRow } from "@/db/schema";
import { commitItems, commitPromptRef } from "@/lib/prompts/commit-items";
import type { FolderProject } from "@/lib/prompts/project-of-folder";
import { cleanPrompt, type PromptProgress, type RecordedPrompt } from "@/lib/prompts/read";
import { guardSinkRow } from "@/lib/secret-redact";

/** A prompt Loki queued can reach its session this much later. */
const SENT_BEFORE_MS = 45 * 60_000;
const CLOCKS_DIFFER_MS = 5 * 60_000;

/** The start of a prompt as both records have it: spaces and hidden secrets aside. */
const opening = (text: string | null) =>
  cleanPrompt(text ?? "")
    .replace(/\s+/g, " ")
    .slice(0, 160);

export async function recordPrompt(
  userId: string,
  project: FolderProject,
  machine: string,
  p: RecordedPrompt,
): Promise<void> {
  const at = new Date(p.at);
  const [known] = await db
    .select({ id: promptHistory.id })
    .from(promptHistory)
    .where(and(eq(promptHistory.userId, userId), eq(promptHistory.sourceKey, p.key)))
    .limit(1);
  if (known) return;
  const facts = {
    sourceKey: p.key,
    ref: p.ref,
    sessionId: p.sessionId,
    machine,
    folder: p.folder,
    branch: p.branch,
  };
  // Loki sent it, or the capture hook told of it first: one prompt, one row.
  const near = await db
    .select()
    .from(promptHistory)
    .where(
      and(
        eq(promptHistory.userId, userId),
        isNull(promptHistory.sourceKey),
        sql`lower(${promptHistory.projectKey}) = lower(${project.name})`,
        gte(promptHistory.dispatchedAt, new Date(at.getTime() - SENT_BEFORE_MS)),
        lte(promptHistory.dispatchedAt, new Date(at.getTime() + CLOCKS_DIFFER_MS)),
      ),
    )
    .orderBy(desc(promptHistory.dispatchedAt))
    .limit(60);
  const words = opening(p.text);
  const same = near.find((r) =>
    [r.resolvedPrompt, r.customPrompt].some((t) => opening(t) === words),
  );
  if (same) {
    await db
      .update(promptHistory)
      .set({
        ...facts,
        sender: same.sender ?? (same.runId ? "person" : p.sender),
        how: same.how ?? (same.runId ? "sent" : p.how),
        ...(same.itemsEdited ? {} : { items: p.items }),
      })
      .where(eq(promptHistory.id, same.id));
    return;
  }
  await db
    .insert(promptHistory)
    .values(
      guardSinkRow("prompt_history", {
        ...facts,
        userId,
        projectId: project.id,
        projectKey: project.name,
        projectPath: project.dirPath ?? p.folder,
        adapter: p.tool,
        intent: "custom" as const,
        customPrompt: p.text,
        resolvedPrompt: p.text,
        sender: p.sender,
        how: p.how,
        items: p.items,
        dispatchedAt: at,
      }),
    )
    .onConflictDoNothing();
}

export async function recordPromptProgress(userId: string, p: PromptProgress): Promise<void> {
  await db
    .update(promptHistory)
    .set({
      ...(p.model ? { model: p.model } : {}),
      outputTokens: p.outputTokens,
      ...(p.lastAt ? { lastAt: new Date(p.lastAt) } : {}),
    })
    .where(and(eq(promptHistory.userId, userId), eq(promptHistory.sourceKey, p.key)));
}

export type ReportedCommit = {
  sha: string;
  at: string;
  subject: string;
  folder: string;
  branch: string | null;
  prd: string;
  prompt: string;
};

export async function recordCommit(
  userId: string,
  project: FolderProject,
  c: ReportedCommit,
): Promise<void> {
  const at = new Date(c.at);
  const ref = commitPromptRef(c.prompt);
  const mine = eq(promptHistory.userId, userId);
  const newest = (where: Parameters<typeof and>[0]) =>
    db
      .select({ id: promptHistory.id })
      .from(promptHistory)
      .where(and(mine, where))
      .orderBy(desc(promptHistory.dispatchedAt))
      .limit(1);
  const [named] = ref ? await newest(eq(promptHistory.ref, ref)) : [];
  const [before] = named
    ? []
    : await newest(and(eq(promptHistory.folder, c.folder), lte(promptHistory.dispatchedAt, at)));
  const promptId = named?.id ?? before?.id ?? null;
  const row = guardSinkRow("work_commits", {
    userId,
    projectId: project.id,
    projectKey: project.name,
    sha: c.sha,
    subject: c.subject,
    folder: c.folder,
    branch: c.branch,
    items: commitItems(c.prd, c.subject),
    promptId,
    promptBy: named ? ("trailer" as const) : before ? ("time" as const) : null,
    committedAt: at,
  });
  await db
    .insert(workCommits)
    .values(row)
    .onConflictDoUpdate({
      target: [workCommits.userId, workCommits.sha],
      set: {
        items: row.items,
        // The prompt may have been read after the commit was.
        promptId: sql`coalesce(${workCommits.promptId}, excluded.prompt_id)`,
        promptBy: sql`coalesce(${workCommits.promptBy}, excluded.prompt_by)`,
      },
    });
}

export type TracedPrompt = {
  id: string;
  ref: string | null;
  at: Date;
  text: string;
  sender: "person" | "agent" | "loki" | null;
  how: "typed" | "sent" | "queued" | "scheduled" | null;
  tool: string;
  model: string | null;
  machine: string | null;
  sessionId: string | null;
  folder: string | null;
  branch: string | null;
  runId: string | null;
  items: string[];
  itemsEdited: boolean;
  outputTokens: number | null;
  lastAt: Date | null;
  commits: WorkCommitRow[];
};

const ofProject = (
  table: typeof promptHistory | typeof workCommits,
  project: { id: string; keys: string[] },
) =>
  sql`(${table.projectId} = ${project.id} or lower(${table.projectKey}) in (${sql.join(
    project.keys.map((k) => sql`${k.toLowerCase()}`),
    sql`, `,
  )}))`;

/** R137.3 is part of R137: an item has its own links and its parts'. */
const linksTo = (table: typeof promptHistory | typeof workCommits, item: string) =>
  sql`exists (select 1 from jsonb_array_elements_text(coalesce(${table.items}, '[]'::jsonb)) as linked(id)
    where linked.id = ${item} or starts_with(linked.id, ${`${item}.`}))`;

/**
 * A project's prompts, newest first, each with the commits made for it. With
 * an item: the prompts that name it, and those whose commits do.
 */
export async function listTracedPrompts(
  userId: string,
  project: { id: string; keys: string[] },
  opts: { item?: string; before?: Date; limit?: number } = {},
): Promise<{ prompts: TracedPrompt[]; loose: WorkCommitRow[] }> {
  const { item } = opts;
  const itemCommits = item
    ? await db
        .select()
        .from(workCommits)
        .where(
          and(
            eq(workCommits.userId, userId),
            ofProject(workCommits, project),
            linksTo(workCommits, item),
          ),
        )
        .orderBy(desc(workCommits.committedAt))
        .limit(100)
    : [];
  const viaCommit = [...new Set(itemCommits.flatMap((c) => (c.promptId ? [c.promptId] : [])))];
  const rows = await db
    .select()
    .from(promptHistory)
    .where(
      and(
        eq(promptHistory.userId, userId),
        ofProject(promptHistory, project),
        opts.before ? lte(promptHistory.dispatchedAt, opts.before) : undefined,
        item
          ? viaCommit.length
            ? sql`(${linksTo(promptHistory, item)} or ${inArray(promptHistory.id, viaCommit)})`
            : linksTo(promptHistory, item)
          : undefined,
      ),
    )
    .orderBy(desc(promptHistory.dispatchedAt))
    .limit(opts.limit ?? 30);
  const commits = rows.length
    ? await db
        .select()
        .from(workCommits)
        .where(
          and(
            eq(workCommits.userId, userId),
            inArray(
              workCommits.promptId,
              rows.map((r) => r.id),
            ),
          ),
        )
        .orderBy(desc(workCommits.committedAt))
    : [];
  const shown = new Set(commits.map((c) => c.id));
  return {
    prompts: rows.map((r) => ({
      id: r.id,
      ref: r.ref,
      at: r.dispatchedAt,
      text: r.customPrompt ?? r.resolvedPrompt ?? "",
      sender: r.sender ?? (r.runId ? "person" : null),
      how: r.how ?? (r.runId ? "sent" : null),
      tool: r.adapter,
      model: r.model,
      machine: r.machine,
      sessionId: r.sessionId,
      folder: r.folder,
      branch: r.branch,
      runId: r.runId,
      items: r.items ?? [],
      itemsEdited: r.itemsEdited,
      outputTokens: r.outputTokens,
      lastAt: r.lastAt,
      commits: commits.filter((c) => c.promptId === r.id),
    })),
    loose: itemCommits.filter((c) => !shown.has(c.id)),
  };
}

/** Where the change of each run is by now, as last read from GitHub. */
export async function shipStatesOfRuns(
  userId: string,
  runIds: readonly string[],
): Promise<Map<string, string>> {
  if (runIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: orchestrationRuns.id,
      state: sql<string | null>`${orchestrationRuns.payload}->'fix'->>'state'`,
    })
    .from(orchestrationRuns)
    .where(and(eq(orchestrationRuns.userId, userId), inArray(orchestrationRuns.id, [...runIds])));
  return new Map(rows.flatMap((r) => (r.state ? [[r.id, r.state] as const] : [])));
}

/** The person's own correction of what a prompt was for; it stays. */
export async function setPromptItems(
  userId: string,
  promptId: string,
  items: string[],
): Promise<boolean> {
  const rows = await db
    .update(promptHistory)
    .set({ items, itemsEdited: true })
    .where(and(eq(promptHistory.userId, userId), eq(promptHistory.id, promptId)))
    .returning({ id: promptHistory.id });
  return rows.length > 0;
}
