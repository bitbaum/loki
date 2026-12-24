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
import { coldStartWorkspaceDir, getExecutionAccess } from "@/lib/execution-access";
import { DEFAULT_ADAPTER_ID } from "@/lib/orchestration";
import { baseProjectKey, deriveRunTab } from "@/lib/run-tab";
import { spokenSessionName } from "@/lib/session-list-display";
import { SENDS_WORK_FROM } from "@/lib/handoff/branch";
import { rememberedOf } from "@/lib/handoff/remembered";
import { runnerHas } from "@/lib/runner-version";
import {
  cloudContinuePrompt,
  continueRefusal,
  handoffBranch,
  localHandoffPrompt,
} from "@/lib/continue-in-cloud";

export type ContinueInCloudResult =
  | {
      ok: true;
      /** The cloud session's tab, to open in the Terminal. */
      cloudTab: string;
      branch: string;
      /** This computer was connected and was asked to push its work. */
      handoffAsked: boolean;
    }
  | { ok: false; status: 403 | 404 | 409; error: string };

export async function continueInCloud(
  userId: string,
  input: { tab: string; agent?: string | null },
  now = new Date(),
): Promise<ContinueInCloudResult> {
  const projectKey = baseProjectKey(input.tab);
  const [access, projects] = await Promise.all([
    getExecutionAccess(userId),
    ensureUserProjectEntityLinks(userId).catch(() => []),
  ]);
  const project = projects.find((p) => p.name.toLowerCase() === projectKey.toLowerCase()) ?? null;
  const dir = project ? coldStartWorkspaceDir(project.name, project.gitUrl) : null;
  const refusal = continueRefusal({
    cloudBuilderAllowed: access.cloudBuilderAllowed,
    cloudOnline: Boolean(access.presence.cloud),
    project: project ? { gitCloneable: dir !== null } : null,
  });
  if (refusal) return { ok: false, ...refusal };

  const branch = handoffBranch(input.tab, now);
  const handoffAsked = Boolean(access.presence.local);
  const agent = input.agent || DEFAULT_ADAPTER_ID;

  const { excerpt, excerptKind } = rememberedOf(userId, input.tab, "local");

  // An agent that is out of its limit cannot push anything: the computer does.
  const here = handoffAsked ? await getRuntimeSnapshot(userId, "local").catch(() => null) : null;
  const pane = here?.panes?.find((p) => p.tab.toLowerCase() === input.tab.toLowerCase());
  const machineSends = pane?.waiting === "limit" && runnerHas(here?.runnerVersion, SENDS_WORK_FROM);
  if (machineSends) {
    await enqueueTabCommand(userId, "close_tab", {
      tab: input.tab,
      channel: "local",
      sendTo: branch,
      projectKey: project!.name,
    });
  } else if (handoffAsked) {
    await enqueueInjectCommand(userId, {
      tab: input.tab,
      channel: "local",
      prompt: localHandoffPrompt(branch),
      promptLabel: "Continue in the cloud",
    });
  }
  const cloudTab = deriveRunTab(project!.name, randomUUID());
  await enqueueDispatchCommand(userId, {
    tab: cloudTab,
    channel: "cloud",
    dir: dir!,
    agent,
    prompt: cloudContinuePrompt({ branch, handoffAsked, excerpt, excerptKind }),
    promptLabel: "Continue in the cloud",
    projectKey: project!.name,
    name: `${project!.name} (continued)`,
  });
  await recordMachineMove(userId, {
    tab: cloudTab,
    title: spokenSessionName(input.tab),
    from: "local",
    to: "cloud",
  });
  return { ok: true, cloudTab, branch, handoffAsked };
}
