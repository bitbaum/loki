/**
 * What an AI chat says it is doing, in plain words (redesign PRD 6.2.1, item
 * R14.1): one short phrase about the thing being worked on. Never a raw tool
 * name, an id or a path, and never a bare "Working on it" while something
 * more specific is known.
 *
 * The chat package (@bitbaum/chatkit) owns the display: the line, its clock
 * and the list of steps it opens to. Loki maps its own steps and tool calls
 * to the words here. Pure.
 */
import { LOKI_STATUS_COPY, type LokiStatusLabel } from "@/lib/loki/stream";

/** One phrase per tool Loki's chat can call (lib/agent/tools/registry). */
export const TOOL_STEP_WORDS: Readonly<Record<string, string>> = {
  ask_openclaw: "Asking your assistant on the machine",
  create_website: "Starting a website",
  fill_web_form: "Filling in a web form",
  fleet_status: "Checking what your sessions are doing",
  list_active_agents: "Checking which sessions are working",
  list_alerts: "Reading your alerts",
  list_commitments: "Reading what you promised and to whom",
  list_crew: "Reading your crew",
  list_feedback: "Reading the feedback on your sites",
  list_goals: "Reading your goals",
  list_habits: "Reading your habits",
  list_human_tasks: "Reading the tasks that wait for a person",
  list_notes: "Reading your notes",
  list_pending_approvals: "Checking what waits for your yes",
  list_projects: "Looking through your projects",
  list_runs: "Reading what your sessions did",
  propose_action: "Preparing an action for your approval",
  propose_human_task: "Writing a task for a person",
  read_website: "Reading a web page",
  search_knowledge: "Searching what Loki knows about your work",
  search_people: "Looking up a person",
  set_away: "Setting when you are away",
  set_preview_code: "Setting the access code for a preview",
  suggest_builds: "Looking for what could be built next",
};

/** A tool with no phrase of its own: true, and still not its raw name. */
export const UNNAMED_TOOL_STEP = "Looking something up";

export function toolStepWords(name: string): string {
  return TOOL_STEP_WORDS[name] ?? UNNAMED_TOOL_STEP;
}

/** A further pass of the model after it used tools. */
export const NEXT_ROUND_STEP = "Reading what it found";

export type LiveStepFacts = {
  /** The stage the server named, when it named one. */
  status: LokiStatusLabel | null;
  /** Tools running now, oldest first. */
  runningTools: readonly string[];
  /** Which pass of the model this is; 0 before the first. */
  round: number;
  /** Words of the answer have started to arrive. */
  answering: boolean;
};

/**
 * The current step, most specific first:
 *   a named stage other than the generic one;
 *   the tool running now;
 *   the answer being written;
 *   a further pass after tools;
 *   before anything is known: "Reading your message";
 *   and only then the generic line.
 */
export function liveStepWords(facts: LiveStepFacts): string {
  if (facts.status && facts.status !== "thinking") return LOKI_STATUS_COPY[facts.status];
  const tool = facts.runningTools.at(-1);
  if (tool) return toolStepWords(tool);
  if (facts.answering) return "Writing the answer";
  if (facts.round > 1) return NEXT_ROUND_STEP;
  if (facts.round === 0 && !facts.status) return "Reading your message";
  return LOKI_STATUS_COPY.thinking;
}
