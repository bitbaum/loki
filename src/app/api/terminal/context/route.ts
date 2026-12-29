/**
 * GET /api/terminal/context?channel=cloud|local
 *
 * Everything the terminal's mode bar needs, and nothing else: the agent
 * catalog (with runner-reported availability) plus, per open tab, the working
 * directory and the agent currently preferred there.
 *
 * Deliberately NOT `/api/control` — that route assembles git state, queues,
 * activity timelines and outcome streaks for every project. The terminal needs
 * three fields per tab. Reusing the heavy route would have made opening a
 * terminal cost a full Control refresh on a 5s cadence.
 *
 * SSOT is preserved: the catalog is built by the same
 * `buildSwitchableAgentCatalog` + runner-availability derivation the Control
 * route uses, and tab→dir comes from `user_projects` exactly as tab-inject
 * resolves it.
 */
import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { z } from "@/lib/api/route-helpers";
import type { AgentCatalog } from "@/lib/agent-catalog";
import { loadTerminalContext } from "@/lib/terminal/context-load";

export const runtime = "nodejs";

const Channel = z.enum(BUILDER_CHANNELS);

/** One open tab, resolved to the things the mode bar can act on. */
export type TerminalTabContext = {
  tab: string;
  /** Absolute project directory — required by /api/control/switch-agent. */
  dir: string | null;
  /** Preferred agent for this tab, if the project records one. */
  agentPref: string | null;
  /** Registered project this tab resolves to — by name, else by pane cwd. */
  projectName: string | null;
  /** user_projects id for that project — what /api/providers scopes on. */
  projectId: string | null;
  /** Agent CLIs actually running in this tab's panes ("claude", "grok", …),
   *  from the runner's pane topology. Empty when unknown or shell-only. */
  liveAgents: string[];
};

/** A project the terminal can start an agent in, when nothing is running. */
export type TerminalLaunchProject = {
  name: string;
  dir: string | null;
  agentPref: string | null;
};

export type TerminalContext = {
  agents: AgentCatalog;
  tabs: TerminalTabContext[];
  /** Same eligibility rule as Control's launch modal: a linked directory. */
  launchable: TerminalLaunchProject[];
  /** A task can also start a repository-only project through tab-inject. */
  startable: { name: string; agentPref: string | null }[];
};

export async function GET(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = Channel.safeParse(new URL(req.url).searchParams.get("channel"));
  const channel = parsed.success ? parsed.data : undefined;
  return NextResponse.json(await loadTerminalContext(userId, channel));
}
