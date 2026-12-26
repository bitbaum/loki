/**
 * Project-aware Loki chat — SSOT for injecting Loki project profiles into
 * chat turns (same getProjectContext as dispatch, without sending work to the runner).
 */
import { userWords, USER_MESSAGE_MARKER } from "@/lib/loki/chat-scope";
import { FOR_AN_ANSWER, loadPicture } from "@/lib/awareness/load";
import { asksForPicture, pictureWords } from "@/lib/awareness/next-step";
import { readWithin } from "@/lib/awareness/read-within";
import { getProjectContext } from "@/db/queries/project-context";
import { getUserProjects } from "@/db/queries/user-projects";
import { describePlan } from "@/lib/mcp/describe-plan";
import { readPlan } from "@/lib/mcp/plan";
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

const PLAN_WAIT_MS = 6_000;

/**
 * Asked how things stand, Loki answers from what is read now (R92), and about
 * a project from its plan: on 26 Dec 2026 it said "not in your data" of a plan
 * its own page showed, and proposed work from an old document instead.
 */
async function liveFacts(
  userId: string,
  asked: string,
  projectKey: string | null,
  timeZone?: string,
): Promise<string | null> {
  if (!asksForPicture(asked)) return null;
  const [picture, plan] = await Promise.all([
    loadPicture(userId, FOR_AN_ANSWER).then(
      (p) => pictureWords(p, timeZone),
      () => null,
    ),
    projectKey
      ? readWithin(`plan:${userId}:${projectKey}`, PLAN_WAIT_MS, () =>
          readPlan(userId, projectKey, {}),
        )
      : null,
  ]);
  const said = [
    plan &&
      `The plan of ${projectKey}. It is the answer to what is built, what is left and what comes next: notes and documents that say otherwise are older.\n${describePlan(plan, undefined, false)}`,
    picture,
  ].filter(Boolean);
  if (said.length === 0) return null;
  return `[Facts for this answer, read just now. Use the few that answer the question; say so when one that matters is unknown.]\n${said.join("\n\n")}\n`;
}

/**
 * A question that comes from outside the chat page (a connected AI app, voice,
 * OrangeCat), with the same live facts. One already wrapped stays as it is.
 */
export async function withLiveFacts(
  userId: string,
  message: string,
  timeZone?: string,
): Promise<string> {
  if (message.includes(USER_MESSAGE_MARKER) || !asksForPicture(userWords(message))) return message;
  const names = (await getUserProjects(userId).catch(() => [])).map((p) => p.name);
  const facts = await liveFacts(
    userId,
    message,
    resolveProjectFromContext(message, undefined, names),
    timeZone,
  ).catch(() => null);
  return facts ? [facts, USER_MESSAGE_MARKER, message].join("\n") : message;
}

/** Prepend the project brief + goals block when a project is in scope. */
export async function buildLokiChatPrompt(
  userId: string,
  userMessage: string,
  projectKey: string | null,
  /** The asker's zone, for the times in the facts. */
  timeZone?: string,
): Promise<string> {
  const [live, ctx] = await Promise.all([
    liveFacts(userId, userMessage, projectKey, timeZone).catch(() => null),
    projectKey ? getProjectContext(userId, projectKey).catch(() => null) : null,
  ]);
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
