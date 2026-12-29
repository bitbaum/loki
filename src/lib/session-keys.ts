/**
 * Keys into one of a person's sessions, from the server: into the terminal on
 * this machine when it is here, else to the runner that has it. The caller
 * has checked who asks and that the session is theirs.
 */
import { executor } from "@/lib/agent-execution";
import { workspaceIdFor } from "@/lib/agent-execution/ownership";
import { publishFastLaneEvent } from "@/lib/bridge-publish";
import type { RunnerChannel } from "@/db/schema/pending-commands";
import { isRuntimeAvailable } from "@/lib/runtime";

export async function sendSessionKeys(
  userId: string,
  session: { tab: string; channel?: RunnerChannel; machineId?: string },
  keys: string,
): Promise<"pty" | "bridge"> {
  const id = workspaceIdFor(userId, session.tab);
  const here = isRuntimeAvailable() ? executor.get(id) : null;
  if (here && here.status !== "exited" && !session.machineId) {
    if (keys) executor.write(id, keys);
    return "pty";
  }
  await publishFastLaneEvent({
    kind: "rawkey",
    u: userId,
    tab: session.tab,
    b: keys,
    ...(session.channel ? { ch: session.channel } : {}),
    ...(session.machineId ? { m: session.machineId } : {}),
  });
  return "bridge";
}
