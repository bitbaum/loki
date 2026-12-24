/**
 * What loki_handoff_read and loki_handoff_write do, over the same queries the
 * Loki pages use. Kept beside services.ts because joining four sources is more
 * than an adapter line.
 *
 * A project is matched against the caller's OWN list, exactly as named, before
 * anything is read or written: another account's project is "not found".
 */
import { createHash } from "node:crypto";
import { getUserProjects } from "@/db/queries/user-projects";
import { getProjectState, getProjectStateForProject } from "@/db/queries/project-states";
import { listSessionHandoffs } from "@/db/queries/session-handoffs";
import { newestWorkNotes, saveWorkNote } from "@/db/queries/work-notes";
import { findInjectProject } from "@/lib/inject-project";
import { readCheckpoint } from "@/lib/handoff-checkpoint";
import { listProjectPrds } from "@/lib/prd/load";
import { projectStateKeys } from "@/lib/project-build-status";
import { withLatestHandoff } from "@/lib/session-handoff-log";
import { workNote } from "@/lib/work-handoff";
import type { HandoffNote, HandoffRead, HandoffWritten } from "@/lib/mcp/types";

const NOTES = 10;
const HANDOFFS = 5;
/** The repository is the slow part, and never a reason to answer nothing. */
const REPO_WAIT_MS = 12_000;

function within<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    work.catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), REPO_WAIT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

export async function readHandoffs(
  userId: string,
  name: string,
  item?: string,
): Promise<HandoffRead | null> {
  const project = findInjectProject(await getUserProjects(userId), name);
  if (!project) return null;
  const keys = projectStateKeys({
    name: project.name,
    dirPath: project.dirPath,
    gitUrl: project.gitUrl,
  });
  const [kept, state, checkpoint, plans] = await Promise.all([
    listSessionHandoffs(userId, keys, HANDOFFS),
    project.entityProjectId
      ? getProjectStateForProject(userId, project.entityProjectId, keys)
      : getProjectState(userId, project.name),
    within(readCheckpoint(project.gitUrl), null),
    // A note on a plan item is filed under the plan's folder name.
    within(listProjectPrds(project.gitUrl, fetch, { viewerId: userId }), []),
  ]);
  return {
    project: project.name,
    handoffs: withLatestHandoff(
      kept,
      state && {
        tab: state.projectKey,
        done: state.sessionDone,
        next: state.sessionNext,
        tests: state.sessionTests,
        todos: state.sessionTodos,
        health: state.sessionHealth,
        commit: state.sessionCommit,
        at: state.sessionUpdatedAt,
      },
    ).slice(0, HANDOFFS),
    notes: await newestWorkNotes(userId, { keys: [...keys, ...plans], item, limit: NOTES }),
    checkpoint,
  };
}

/** The same words sent twice are one note, so a retry cannot double it. */
function noteId(userId: string, note: HandoffNote): string {
  const h = createHash("sha256")
    .update(JSON.stringify([userId, note]))
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function writeHandoff(userId: string, note: HandoffNote): Promise<HandoffWritten> {
  const project = findInjectProject(await getUserProjects(userId), note.project);
  if (!project) return { ok: false, reason: "no-project" };
  const parsed = workNote.safeParse({
    id: noteId(userId, { ...note, project: project.name }),
    project: project.name,
    item: note.item,
    speaker: note.agent ?? "Connected agent",
    target: note.target ?? "Everyone",
    model: note.model,
    kind: note.kind,
    text: note.text,
  });
  if (!parsed.success) return { ok: false, reason: "refused" };
  const saved = await saveWorkNote(userId, parsed.data);
  if (saved === "conflict") return { ok: false, reason: "refused" };
  return { ok: true, id: parsed.data.id, project: project.name, again: saved === "already-saved" };
}
