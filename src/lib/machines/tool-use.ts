/** Whether an AI tool works or is idle on a machine, from its sessions (R94). */
export function toolUseLine(
  /** By the name a person reads, as the sessions carry it. */
  tool: string,
  sessions: ReadonlyArray<{ aiTool: string | null; state: string }>,
): string {
  const open = sessions.filter((s) => s.aiTool === tool);
  const working = open.filter((s) => s.state === "working").length;
  const waiting = open.filter((s) => s.state === "waiting").length;
  const count = (n: number) => `${n} session${n === 1 ? "" : "s"}`;
  if (working) return `Working in ${count(working)}`;
  if (waiting) return `Waiting for you in ${count(waiting)}`;
  return open.length ? `Idle, ${count(open.length)} open` : "Idle";
}
