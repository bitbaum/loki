/**
 * Project-aware Loki chat — SSOT for injecting Loki project profiles into
 * chat turns (same getProjectContext as dispatch, without sending work to the runner).
 */
import { USER_MESSAGE_MARKER } from "@/lib/loki/chat-scope";
import { FOR_AN_ANSWER, loadPicture } from "@/lib/awareness/load";
import { asksForPicture, pictureWords } from "@/lib/awareness/next-step";
import { getProjectContext } from "@/db/queries/project-context";
import { renderProjectContextBlock } from "@/lib/orchestration";
import type { CommandResolution } from "@/lib/command-resolve";
import { resolveProjectFromContext } from "@/lib/project-mention";

/** Which fleet project this chat turn is about — selection, resolver, or name in text. */
export function resolveLokiChatProjectKey(
  resolution: CommandResolution,
  selectedProjects: string[],
  projectNames: string[],
  text: string,
): string | null {
  if (resolution.projectKey) return resolution.projectKey;
  return resolveProjectFromContext(text, selectedProjects[0], projectNames);
}

/** Prepend the project brief + goals block when a project is in scope. */
export async function buildLokiChatPrompt(
  userId: string,
  userMessage: string,
  projectKey: string | null,
  /** The asker's zone, for the times in the facts. */
  timeZone?: string,
): Promise<string> {
  // Asked how things stand, Loki answers from what is read now (R92).
  const [picture, ctx] = await Promise.all([
    asksForPicture(userMessage)
      ? loadPicture(userId, { ...FOR_AN_ANSWER, about: projectKey }).then(
          (p) => pictureWords(p, timeZone),
          () => null,
        )
      : null,
    projectKey ? getProjectContext(userId, projectKey).catch(() => null) : null,
  ]);
  const live = picture
    ? `[Facts for this answer, read just now. Use the few that answer the question; say so when one that matters is unknown.]\n${picture}\n`
    : null;
  const bare = live ? [live, USER_MESSAGE_MARKER, userMessage].join("\n") : userMessage;
  if (!projectKey) return bare;

  const block = renderProjectContextBlock(ctx ?? undefined);
  if (!block) return bare;

  return [
    `[Scoped to project: ${projectKey}]`,
    block,
    ...(live ? [live] : []),
    "",
    USER_MESSAGE_MARKER,
    userMessage,
  ].join("\n");
}
