/**
 * One AI tool's state across a person's machines, in one line: the best of
 * them, since any machine that can start it will do. The words and the reset
 * time are the ones New session shows (lib/agents/launch-tool-state). Pure.
 */
import type { LaunchMachineView } from "./launch-options";

export function engineStateLine(
  machines: ReadonlyArray<Pick<LaunchMachineView, "online" | "tools">>,
  id: string,
): { ready: boolean; line: string } | null {
  const here = machines.filter((m) => m.online).flatMap((m) => m.tools.filter((t) => t.id === id));
  if (here.some((t) => t.startable && t.left !== 0)) return { ready: true, line: "Ready" };
  const said =
    here.find((t) => t.state === "out_of_limit") ??
    here.find((t) => t.state !== "not_installed") ??
    here[0];
  return said ? { ready: false, line: said.reason } : null;
}
