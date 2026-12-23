/**
 * The handoffs a project's sessions left, kept: who wrote each one (AI tool
 * and model), what was done, what comes next.
 *
 * `project_states` holds only the newest handoff and not its author, so an
 * agent picking up the work could not see what came before or from whom. Each
 * accepted handoff is therefore also kept as one `agent_messages` row of type
 * "handoff", beside the work notes (lib/work-handoff.ts): the same account
 * scope, export and deletion, and no second store.
 *
 * Pure: text in, rows and entries out. The queries are db/queries/session-handoffs.ts.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { baseProjectKey } from "@/lib/run-tab";
import { filterSecrets } from "@/lib/session-transcript";

export const HANDOFF_MESSAGE_TYPE = "handoff";
/** A handoff is a few lines; a longer field is a pasted log. */
const FIELD_MAX = 4000;

/** What a session reported, as both ingestion routes have it. */
export type HandoffReport = {
  /** The session's tab: the project's key, or `<project>~<run>` for a one-off. */
  tab: string;
  done?: string | null;
  next?: string | null;
  tests?: string | null;
  todos?: string | null;
  health?: string | null;
  commit?: string | null;
};

const stored = z.object({
  tab: z.string(),
  agent: z.string().nullable(),
  model: z.string().nullable(),
  done: z.string(),
  next: z.string(),
  tests: z.string(),
  todos: z.string(),
  health: z.string(),
  commit: z.string(),
});
export type SessionHandoffEntry = z.infer<typeof stored> & { at: string };

export type HandoffAuthor = { agent: string | null; model: string | null };

/**
 * Who wrote it. The run that was open when the handoff was written names the
 * tool and its model. Without one, a single tool seen running in the tab is
 * the author; two are not guessed between.
 */
export function handoffAuthor(input: {
  at: Date;
  activeAgents?: readonly string[] | null;
  run?: {
    adapter: string;
    startedAt: Date;
    finishedAt: Date | null;
    payload?: { model?: unknown } | null;
  } | null;
}): HandoffAuthor {
  const { run, at } = input;
  const live = [...new Set(input.activeAgents ?? [])];
  const covers = !!run && run.startedAt <= at && (run.finishedAt === null || run.finishedAt >= at);
  // A tool seen in the tab outranks a run that names another one.
  if (run && covers && (live.length === 0 || live.includes(run.adapter))) {
    const model = run.payload?.model;
    return { agent: run.adapter, model: typeof model === "string" && model ? model : null };
  }
  return { agent: live.length === 1 ? live[0] : null, model: null };
}

const field = (value: string | null | undefined) =>
  filterSecrets(value?.trim() ?? "").slice(0, FIELD_MAX);

/** Same words from the same session are one handoff, however often they are pushed. */
export function handoffMessageId(report: HandoffReport): string {
  const said = [report.tab.toLowerCase(), field(report.done), field(report.next)].join("\u0000");
  return `handoff:${createHash("sha256").update(said).digest("hex").slice(0, 40)}`;
}

/** Null when the session said neither what it did nor what comes next. */
export function handoffRow(userId: string, report: HandoffReport, author: HandoffAuthor, at: Date) {
  const body: z.infer<typeof stored> = {
    tab: report.tab,
    ...author,
    done: field(report.done),
    next: field(report.next),
    tests: field(report.tests),
    todos: field(report.todos),
    health: field(report.health),
    commit: field(report.commit),
  };
  if (!body.done && !body.next) return null;
  return {
    userId,
    msgId: handoffMessageId(report),
    type: HANDOFF_MESSAGE_TYPE,
    ts: at.toISOString(),
    fromAgent: author.agent ?? "unknown",
    toAgent: "next",
    re: baseProjectKey(report.tab).toLowerCase(),
    body: JSON.stringify(body),
  };
}

export function parseHandoff(row: { body: string; ts: string }): SessionHandoffEntry | null {
  try {
    const parsed = stored.safeParse(JSON.parse(row.body));
    return parsed.success ? { ...parsed.data, at: row.ts } : null;
  } catch {
    return null;
  }
}

/**
 * The kept handoffs, newest first, with the one on the project's live row put
 * in when it is not among them (written before handoffs were kept).
 */
export function withLatestHandoff(
  kept: SessionHandoffEntry[],
  live: (HandoffReport & { at: Date | null }) | null,
): SessionHandoffEntry[] {
  const all = [...kept];
  if (live?.at && (field(live.done) || field(live.next))) {
    const id = handoffMessageId(live);
    if (!kept.some((entry) => handoffMessageId(entry) === id)) {
      const row = handoffRow("", live, { agent: null, model: null }, live.at);
      const entry = row && parseHandoff(row);
      if (entry) all.push(entry);
    }
  }
  return all.sort((a, b) => b.at.localeCompare(a.at));
}
