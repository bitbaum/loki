/**
 * "Use another AI tool or computer" on an ended session: the person's own
 * version of the handoff Loki does when a tool runs out (lib/handoff/run).
 * The machine that has the session's folder starts the next tool in it, with a
 * note of where things stood; another machine gets the work sent to it, or goes
 * on from what was pushed when the first one is off.
 */
import { getUserPreferences } from "@/db/queries/user-preferences";
import { getUserProjects } from "@/db/queries/user-projects";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { savedProviderOrder } from "@/lib/provider-switch";
import { baseProjectKey } from "@/lib/run-tab";
import { findSession } from "@/lib/session-index-load";
import { handoffOptions, type HandoffMachine, type HandoffTarget } from "./plan";
import { canSendWork, projectDirOn, startHandoff } from "./run";

type Refused = { ok: false; status: 404 | 409; error: string };

type Ended = { ok: true; tab: string; machine: HandoffMachine["id"]; tool: string };

async function endedSession(userId: string, tab: string): Promise<Ended | Refused> {
  const session = await findSession(userId, tab);
  if (!session?.tab) {
    return { ok: false, status: 404, error: "Loki does not know this session." };
  }
  if (session.liveness === "live_pty" || session.liveness === "waiting_start") {
    return {
      ok: false,
      status: 409,
      error: "This session is open again. Open it instead.",
    };
  }
  const machine: HandoffMachine["id"] = session.machine === "local" ? "local" : "cloud";
  return { ok: true, tab: session.tab, machine, tool: session.provider ?? "" };
}

/** What can go on with it now, best first. */
export async function carryOnOptions(
  userId: string,
  tab: string,
): Promise<{ ok: true; options: HandoffTarget[] } | Refused> {
  const session = await endedSession(userId, tab);
  if (!session.ok) return session;
  const [{ machines, snapshots }, projects, prefs] = await Promise.all([
    loadLaunchMachines(userId),
    getUserProjects(userId),
    getUserPreferences(userId).catch(() => null),
  ]);
  const key = baseProjectKey(session.tab).toLowerCase();
  const project = projects.find((p) => p.name.toLowerCase() === key);
  const options = handoffOptions({
    fromTool: session.tool,
    fromMachine: session.machine,
    // Only machines that have the project, or can fetch it.
    machines: machines.filter((m) => project && projectDirOn(m.id, project)),
    order: savedProviderOrder(prefs?.agentOrder),
    sameTool: true,
  });
  const sends =
    project !== undefined &&
    canSendWork(
      project,
      machines.find((m) => m.id === session.machine)?.online,
      snapshots.find((s) => s.channel === session.machine),
    );
  return {
    ok: true,
    options: options.map((o) => (o.target.moves ? { ...o.target, sends } : o.target)),
  };
}

export async function carryOn(
  userId: string,
  input: { tab: string; tool: string; machine: HandoffMachine["id"] },
): Promise<{ ok: true; tab: string; commandId: string } | Refused> {
  const session = await endedSession(userId, input.tab);
  if (!session.ok) return session;
  if (input.tool === session.tool && input.machine === session.machine) {
    return {
      ok: false,
      status: 409,
      error: "That is where it ran. Press Resume to go on there.",
    };
  }
  const sent = await startHandoff(userId, {
    kind: "session_handoff",
    tab: session.tab,
    fromTool: session.tool || input.tool,
    fromChannel: session.machine,
    toTool: input.tool,
    toChannel: input.machine,
  });
  return sent.ok ? sent : { ok: false, status: 409, error: sent.error };
}
