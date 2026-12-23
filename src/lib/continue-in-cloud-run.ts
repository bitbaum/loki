/**
 * The DB half of "Continue in the cloud" (lib/continue-in-cloud has the why
 * and the pure parts). Queues the hand-off message to this computer, when it
 * is connected, and the dispatch that continues the work on the cloud builder.
 */
import { randomUUID } from "node:crypto";
import { ensureUserProjectEntityLinks } from "@/db/queries/user-projects";
import { enqueueDispatchCommand, enqueueInjectCommand } from "@/db/queries/pending-commands";
import { coldStartWorkspaceDir, getExecutionAccess } from "@/lib/execution-access";
import { DEFAULT_ADAPTER_ID } from "@/lib/orchestration";
import { baseProjectKey, deriveRunTab } from "@/lib/run-tab";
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

  // A session transcript or terminal screen can contain private turns and
  // credentials. The account has not reviewed either for disclosure to a
  // successor, so do not include them in this dispatch.
  if (handoffAsked) {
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
    prompt: cloudContinuePrompt({ branch, handoffAsked }),
    promptLabel: "Continue in the cloud",
    projectKey: project!.name,
    name: `${project!.name} (continued)`,
  });
  return { ok: true, cloudTab, branch, handoffAsked };
}
