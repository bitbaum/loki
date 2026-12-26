/**
 * What every job Loki sends out is told about the project's plan. Until 26 Dec
 * 2026 only a job started from the plan page knew there was one, so what the
 * chat, another AI app or a schedule had built never reached it. Static and
 * short: no plan is pasted into a task. Pure.
 */
import { ROADMAP_FILE } from "./item-limits";

export const PLAN_LINE = [
  "## The plan",
  `The project's plan is docs/prd/<name>/PRD.md, else ${ROADMAP_FILE}. End each commit message with "PRD: <item ID>" for the item this belongs to, or "PRD: none, <why>". Tick a finished ${ROADMAP_FILE} line, and change what is planned, in the same pull request. With Loki's tools connected, loki_plan_read shows the latest plan.`,
].join("\n");

/** A task that already names its item needs no second instruction. */
export const withPlanLine = (task: string): string =>
  /\bPRD: /.test(task) ? task : `${task}\n\n${PLAN_LINE}`;
