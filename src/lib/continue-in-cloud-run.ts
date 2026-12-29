/**
 * The DB half of "Continue in the cloud" (lib/continue-in-cloud has the why
 * and the pure parts). Queues the hand-off message to this computer, when it
 * is connected, and the dispatch that continues the work on the cloud builder.
 */
import { randomUUID } from "node:crypto";
import { recordMachineMove } from "@/db/queries/control-audit-events";
import { ensureUserProjectEntityLinks } from "@/db/queries/user-projects";
import {
  enqueueDispatchCommand,
  enqueueInjectCommand,
  enqueueTabCommand,
} from "@/db/queries/pending-commands";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { listMachines } from "@/db/queries/machines";
import { coldStartWorkspaceDir, getExecutionAccess } from "@/lib/execution-access";
import { DEFAULT_ADAPTER_ID } from "@/lib/orchestration";
import { baseProjectKey, deriveRunTab } from "@/lib/run-tab";
import { spokenSessionName } from "@/lib/session-list-display";
import { SENDS_WORK_FROM } from "@/lib/handoff/branch";
import { rememberedOf } from "@/lib/handoff/remembered";
import { runnerHas } from "@/lib/runner-version";
import { MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import {
  cloudContinuePrompt,
  continueRefusal,
  handoffBranch,
  localHandoffPrompt,
} from "@/lib/continue-in-cloud";

export type ContinueInCloudResult =
  | {
      ok: true;
      /** The destination session's tab, to open in the Terminal. */
      cloudTab: string;
      branch: string;
      /** The source computer was connected and was asked to push its work. */
      handoffAsked: boolean;
      targetChannel: "cloud" | "local";
      targetMachineId: string | null;
      targetName: string;
    }
  | { ok: false; status: 403 | 404 | 409; error: string };

export async function continueInCloud(
  userId: string,
  input: {
    tab: string;
    agent?: string | null;
    targetChannel?: "cloud" | "local";
    targetMachineId?: string | null;
    sourceChannel?: "cloud" | "local";
    sourceMachineId?: string | null;
  },
  now = new Date(),
): Promise<ContinueInCloudResult> {
  const projectKey = baseProjectKey(input.tab);
  const [access, projects, accountMachines] = await Promise.all([
    getExecutionAccess(userId),
    ensureUserProjectEntityLinks(userId).catch(() => []),
    input.targetMachineId ? listMachines(userId).catch(() => []) : Promise.resolve([]),
  ]);
  const project = projects.find((p) => p.name.toLowerCase() === projectKey.toLowerCase()) ?? null;
  const dir = project ? coldStartWorkspaceDir(project.name, project.gitUrl) : null;

  const targetChannel: "cloud" | "local" =
    input.targetChannel ?? (input.targetMachineId ? "local" : "cloud");
  let targetMachineId: string | null = null;
  let targetName = "Loki Cloud";

  if (targetChannel === "cloud") {
    const refusal = continueRefusal({
      cloudBuilderAllowed: access.cloudBuilderAllowed,
      cloudOnline: Boolean(access.presence.cloud),
      project: project ? { gitCloneable: dir !== null } : null,
    });
    if (refusal) return { ok: false, ...refusal };
  } else {
    if (!project || !dir) {
      return {
        ok: false,
        status: 404,
        error: "This project needs a linked repository before work can move to another computer.",
      };
    }
    if (input.targetMachineId) {
      const targetRow = accountMachines.find((m) => m.machineId === input.targetMachineId);
      if (!targetRow) {
        return { ok: false, status: 404, error: "That target computer or server was not found." };
      }
      const online = now.getTime() - targetRow.lastSeenAt.getTime() <= MACHINE_ONLINE_MS;
      if (!online) {
        return {
          ok: false,
          status: 409,
          error: `${targetRow.displayName ?? targetRow.name ?? "That machine"} appears offline right now.`,
        };
      }
      targetMachineId = targetRow.machineId;
      targetName = targetRow.displayName ?? targetRow.name ?? "Another computer";
    } else if (!access.presence.local) {
      return { ok: false, status: 409, error: "No owned computer is online right now." };
    } else {
      targetName = "the other machine";
    }
  }

  const sourceChannel: "cloud" | "local" = input.sourceChannel ?? "local";
  const branch = handoffBranch(input.tab, now);
  const handoffAsked =
    sourceChannel === "cloud"
      ? Boolean(access.presence.cloud)
      : Boolean(access.presence.local || input.sourceMachineId);
  const agent = input.agent || DEFAULT_ADAPTER_ID;
  const moveLabel = targetChannel === "cloud" ? "Continue in the cloud" : `Move to ${targetName}`;

  const { excerpt, excerptKind } = rememberedOf(userId, input.tab, sourceChannel);

  // An agent that is out of its limit cannot push anything: the computer does.
  const here = handoffAsked
    ? await getRuntimeSnapshot(userId, sourceChannel).catch(() => null)
    : null;
  const pane = here?.panes?.find((p) => p.tab.toLowerCase() === input.tab.toLowerCase());
  const machineSends = pane?.waiting === "limit" && runnerHas(here?.runnerVersion, SENDS_WORK_FROM);
  if (machineSends) {
    await enqueueTabCommand(userId, "close_tab", {
      tab: input.tab,
      channel: sourceChannel,
      ...(input.sourceMachineId ? { machineId: input.sourceMachineId } : {}),
      sendTo: branch,
      projectKey: project!.name,
    });
  } else if (handoffAsked) {
    await enqueueInjectCommand(userId, {
      tab: input.tab,
      channel: sourceChannel,
      ...(input.sourceMachineId ? { machineId: input.sourceMachineId } : {}),
      prompt: localHandoffPrompt(branch),
      promptLabel: moveLabel,
    });
  }
  const cloudTab = deriveRunTab(project!.name, randomUUID());
  await enqueueDispatchCommand(userId, {
    tab: cloudTab,
    channel: targetChannel,
    ...(targetMachineId ? { machineId: targetMachineId } : {}),
    dir: dir!,
    agent,
    prompt: cloudContinuePrompt({ branch, handoffAsked, excerpt, excerptKind }),
    promptLabel: moveLabel,
    projectKey: project!.name,
    name: `${project!.name} (continued)`,
  });
  await recordMachineMove(userId, {
    tab: cloudTab,
    title: spokenSessionName(input.tab),
    from: sourceChannel,
    to: targetChannel,
  });
  return {
    ok: true,
    cloudTab,
    branch,
    handoffAsked,
    targetChannel,
    targetMachineId,
    targetName,
  };
}
