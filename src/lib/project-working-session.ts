/**
 * Who is building a project now, for its row in the Projects list (redesign
 * PRD 6.4, sheet `projects-phone-r3`: "Working · Grok · Your computer"). The
 * sheet's machine name is stale; the row names the machine by its own name.
 *
 * Pure: from the project's newest open run. The AI tool is the run's; the
 * machine is the one that took the run when that was recorded, and is left
 * out when it was not: nothing is filled in.
 */
export type WorkingSession = { aiTool: string | null; machine: string | null };

export function workingSessions(
  runs: ReadonlyArray<{
    projectId: string | null;
    adapter: string | null;
    startedAt: Date;
    finishedAt: Date | null;
    payload: { ranOn?: { channel?: string | null; hostname?: string | null } | null } | null;
  }>,
  names: { aiTools: Readonly<Record<string, string>>; cloud: string },
): Record<string, WorkingSession> {
  const out: Record<string, WorkingSession> = {};
  const newest = new Map<string, (typeof runs)[number]>();
  for (const run of runs) {
    if (!run.projectId || run.finishedAt) continue;
    const seen = newest.get(run.projectId);
    if (!seen || run.startedAt > seen.startedAt) newest.set(run.projectId, run);
  }
  for (const [projectId, run] of newest) {
    const ranOn = run.payload?.ranOn;
    out[projectId] = {
      aiTool: run.adapter ? (names.aiTools[run.adapter] ?? null) : null,
      machine: ranOn?.channel === "cloud" ? names.cloud : (ranOn?.hostname ?? null),
    };
  }
  return out;
}

/** "Building now · Claude Code · g-latitudee7470": only the parts that are known. */
export function buildingNowLine(session: WorkingSession | null | undefined): string {
  return ["Building now", session?.aiTool, session?.machine].filter(Boolean).join(" · ");
}
