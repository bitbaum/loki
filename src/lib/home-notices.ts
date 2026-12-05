/**
 * What Home shows a person about work that did not start, decided in one
 * place from the status model (lib/execution-status).
 *
 * Home drew one red "needs you" row per failed command, whatever the command
 * said (owner's QA, 2026-12-05): a lane's note about its own push hook, the
 * builder's own session cap ("Close one"), "Heidi has not started yet" three
 * times, and a new person's saved first idea as a failure, beside a prompt to
 * install the desktop app. None of those is something the person on Home can
 * act on. The rules, all here:
 *
 *  - a card is for the person (`noticeAudience`): the operator's plumbing and
 *    queue states are never cards;
 *  - work saved for Loki to start is ONE calm card, in the status's own words;
 *  - the same thing about the same project is said once, with a count.
 *
 * Pure: the components render what this returns and match no text themselves.
 */
import type { FailedCommand } from "@/lib/control-types";
import { EXECUTION_STATUS, isQueuedForLoki, noticeAudience } from "@/lib/execution-status";
import { projectTitle } from "@/lib/project-display";

/** What the failed command was trying to do, in words a person would use. */
export function failureTitle(f: Pick<FailedCommand, "tab" | "type" | "unverified">): string {
  const where = f.tab !== "unknown" ? projectTitle({ name: f.tab }) : "a project";
  if (f.unverified) return `${where} has not started yet`;
  if (f.type === "dispatch") return `Couldn't start work in ${where}`;
  if (f.type === "launch_agent") return `Couldn't open a session in ${where}`;
  if (f.type === "switch_agent") return `Couldn't change the agent in ${where}`;
  if (/inject/.test(f.type)) return `Couldn't send your message to ${where}`;
  return `Something didn't run in ${where}`;
}

/** One card: the newest of the failures that say the same thing. */
export type FailureGroup = {
  representative: FailedCommand;
  /** How many failures this card stands for. */
  count: number;
  /** Every failure the card stands for, so Dismiss clears them all. */
  dismissIds: string[];
};

export type HomeFailureNotices = {
  /** Failures the person can do something about, newest first. */
  cards: FailureGroup[];
  /** Projects whose work is saved for Loki to start: the calm card, not a failure. */
  queuedProjects: string[];
};

const at = (f: FailedCommand) => Date.parse(f.executedAt) || 0;

/**
 * Sort the failed commands into what Home shows.
 *
 * Grouping is by (project, title) over the WHOLE list: it was by consecutive
 * rows with identical error text, so three "Heidi has not started yet" with
 * another project's row between them, or with a timestamp in the error, were
 * three cards.
 */
export function homeFailureNotices(failed: readonly FailedCommand[]): HomeFailureNotices {
  const groups = new Map<string, FailureGroup>();
  const queued = new Set<string>();
  for (const f of failed) {
    if (isQueuedForLoki(f.error)) {
      if (f.tab !== "unknown") queued.add(f.tab);
      continue;
    }
    // The builder's own cap is a queue state too ("nobody"); a tooling notice
    // is the operator's. Neither is a card.
    if (noticeAudience(f.error) !== "person") continue;
    const key = `${f.tab.toLowerCase()}\u0000${failureTitle(f)}`;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { representative: f, count: 1, dismissIds: [f.id] });
      continue;
    }
    group.count += 1;
    group.dismissIds.push(f.id);
    if (at(f) > at(group.representative)) group.representative = f;
  }
  return {
    cards: [...groups.values()].sort((a, b) => at(b.representative) - at(a.representative)),
    queuedProjects: [...queued],
  };
}

/**
 * Whether a project's last run error belongs in its "needs you" row, and
 * whether the row belongs there at all. A run that is only waiting for Loki
 * or for a free place did not stop, so it is not a row unless the session
 * itself asked for the person; an operator notice is never the row's words.
 */
export function attentionErrorForPerson(
  error: string | null | undefined,
  sessionAsksForYou: boolean,
): { show: boolean; error: string | null } {
  const audience = noticeAudience(error);
  if (audience === "person") return { show: true, error: error ?? null };
  if (audience === "nobody") return { show: sessionAsksForYou, error: null };
  return { show: true, error: null };
}

export type HomeQueuedCard = {
  title: string;
  line: string;
  /** The projects waiting, as a person names them. */
  projects: string[];
};

/**
 * The one calm card for work saved for Loki to start, in the status model's
 * own words — the same label and line the chat, the project page and
 * /approvals use. Null when nothing is queued.
 */
export function homeQueuedCard(queuedProjects: readonly string[]): HomeQueuedCard | null {
  const seen = new Set<string>();
  const projects: string[] = [];
  for (const name of queuedProjects) {
    const key = name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    projects.push(projectTitle({ name }));
  }
  if (projects.length === 0) return null;
  const status = EXECUTION_STATUS["queued-for-loki"];
  return { title: status.label, line: status.line, projects };
}

/**
 * Whether Home may tell this account to connect a computer or install the
 * desktop app.
 *
 * Not while its work is queued for Loki and it has no builder of its own:
 * Loki starts that work, so "Install the desktop app" beside "you do not need
 * to do anything" was a second, wrong instruction (a new person's first idea,
 * 2026-12-05). An account that has the cloud builder, or has ever connected a
 * computer, still hears about its own builder being offline.
 */
export function showsBuilderSetup(input: {
  queuedForLoki: boolean;
  /** May this account use the cloud builder (control payload). */
  cloudBuilderAllowed: boolean | null | undefined;
  /** No computer of this account's has ever connected. */
  runnerNeverSeen: boolean;
}): boolean {
  if (!input.queuedForLoki) return true;
  const hasOwnBuilder = input.cloudBuilderAllowed === true || !input.runnerNeverSeen;
  return hasOwnBuilder;
}
