/**
 * Sessions heal themselves (redesign PRD R136): when a session that was
 * working is stopped, the runner brings the same work back in the same folder
 * and conversation, or says why it did not. Pure: what to do, and the words
 * the resumed agent gets.
 */
import { sessionEndReason, type SessionEnd } from "@/lib/session-end";

export const HEAL_WINDOW_MS = 60 * 60_000;
export const HEAL_MAX_PER_WINDOW = 3;
export const HEALED_TOO_OFTEN =
  "it stopped more than three times within an hour. Look at it before resuming.";

export type HealPlan = { kind: "leave" } | { kind: "say"; why: string } | { kind: "resume" };

export function healPlan(
  end: Pick<SessionEnd, "why" | "unexpected" | "folder" | "provider">,
  /** When Loki already brought this tab back, as epoch ms. */
  earlier: readonly number[],
  now: number,
): HealPlan {
  // A finished or closed session stays closed. A runner restart brings its
  // tabs back by itself (tab-memory).
  if (!end.unexpected || end.why === "runner-restart") return { kind: "leave" };
  if (end.why === "quota") {
    return {
      kind: "say",
      why: "the AI tool has no usage left. Resume it when the limit resets.",
    };
  }
  if (!end.folder || !end.provider) {
    return { kind: "say", why: "Loki does not know which folder or AI tool it ran in." };
  }
  if (earlier.filter((at) => now - at < HEAL_WINDOW_MS).length >= HEAL_MAX_PER_WINDOW) {
    return { kind: "say", why: HEALED_TOO_OFTEN };
  }
  return { kind: "resume" };
}

/** Stopped because it, or its machine, held too much memory (R76). */
const MEMORY_ENDS = new Set<string>(["over-memory", "builder-at-limit"]);
export const LOWER_MEMORY_PLAN =
  "It was stopped for memory, so use less this time: export NODE_OPTIONS=--max-old-space-size=2048 before Node commands, run only the tests of the files you changed, open no local browser, and leave full builds and test suites to CI.";

export type HealFacts = {
  /** "a1b2c3d fix: …", when the folder is a repository with a commit. */
  lastCommit: string | null;
  /** `git status --porcelain` lines. */
  uncommitted: readonly string[];
  /** The last thing it was asked, and the commits made since (R138.6). */
  lastAsked?: { text: string; at: string; since: readonly string[] } | null;
};

/** Enough to go on from; the whole of it is in the conversation. */
const ASKED_MAX = 1_500;

export function healBrief(
  end: SessionEnd,
  facts: HealFacts,
  /** Another AI tool goes on with it (R89): its name, and where the work came from. */
  handoff?: { by: string; context?: string },
): string {
  const files = facts.uncommitted.slice(0, 15).map((l) => l.trim());
  const more = facts.uncommitted.length - files.length;
  const asked = facts.lastAsked;
  const since = asked?.since ?? [];
  return [
    `${sessionEndReason({ ...end, resumedAt: undefined, notResumed: undefined })} ${
      handoff
        ? `Loki handed the work to you, ${handoff.by}. You are in the same folder and do not have the earlier conversation.`
        : "Loki resumed this session by itself."
    }`,
    end.folder ? `Folder: ${end.folder}.` : "",
    end.task?.trim() ? `The task was: ${end.task.trim()}` : "",
    asked
      ? `The last thing you were asked (${asked.at.slice(0, 16).replace("T", " ")} UTC): ${
          asked.text.length > ASKED_MAX ? `${asked.text.slice(0, ASKED_MAX)}…` : asked.text
        }`
      : "",
    since.length
      ? `Committed since then: ${since.slice(0, 10).join("; ")}${since.length > 10 ? `; and ${since.length - 10} more` : ""}.`
      : asked
        ? "Nothing was committed since then."
        : "",
    facts.lastCommit ? `Last commit: ${facts.lastCommit}.` : "",
    files.length
      ? `Uncommitted files: ${files.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`
      : "No uncommitted files.",
    handoff?.context?.trim() ?? "",
    "Continue the same work. Check the failing checks of the open pull request if there is one. Keep memory low: run one heavy command at a time.",
    MEMORY_ENDS.has(end.why) || end.outOfMemory ? LOWER_MEMORY_PLAN : "",
  ]
    .filter(Boolean)
    .join("\n");
}
