/**
 * What a new session will start as: its project, AI tool and model. One state
 * for the box on the page and the New session dialog, so a pick made in one is
 * the pick in the other. They kept their own, and the dialog opened on another
 * project and model than the box behind it (live walk, 2 Jan 2027).
 */
import { AUTO_CHOICE, pickLaunchTool } from "@/lib/agents/launch-registry";
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";

export type LaunchDraft = {
  /** Null until the person picks: each follows what is on screen. */
  project: string | null;
  tool: string | null;
  model: string;
};

export const EMPTY_DRAFT: LaunchDraft = { project: null, tool: null, model: AUTO_CHOICE };

export type LaunchDraftState = {
  draft: LaunchDraft;
  onDraft: (change: Partial<LaunchDraft>) => void;
};

/** The tool and model a draft means on one machine. A tool that cannot start
 *  there gives way to the next in the person's order, and Auto is no model. */
export function draftEngine(
  draft: LaunchDraft,
  tools: readonly LaunchToolView[],
  order?: readonly string[],
): { tool: LaunchToolView | null; model: string } {
  const picked = tools.find((t) => t.id === draft.tool && t.startable);
  const tool = picked ?? tools.find((t) => t.id === pickLaunchTool(tools, null, order)) ?? null;
  return { tool, model: tool?.models.includes(draft.model) ? draft.model : AUTO_CHOICE };
}
