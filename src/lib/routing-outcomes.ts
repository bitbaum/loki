/**
 * Routing outcomes, kept per account (R93 learning). Fleet aggregates hold
 * only counts, never project content, names or prompts.
 */
export type RoutingOutcome = {
  userId: string;
  workClass: string;
  aiTool: string;
  model: string;
  effort: string;
  success: boolean;
  retries: number;
  tokens: number | null;
  ms: number | null;
  checksPassed: boolean | null;
};

export type OutcomeSummary = {
  workClass: string;
  aiTool: string;
  model: string;
  effort: string;
  results: number;
  passed: number;
};

const byUser = new Map<string, RoutingOutcome[]>();

export function recordOutcome(row: RoutingOutcome): void {
  const list = byUser.get(row.userId) ?? [];
  list.push(row);
  byUser.set(row.userId, list.slice(-200));
}

export function outcomesFor(userId: string): RoutingOutcome[] {
  return [...(byUser.get(userId) ?? [])];
}

export function summarizeOutcomes(userId: string): OutcomeSummary[] {
  const bag = new Map<string, OutcomeSummary>();
  for (const row of outcomesFor(userId)) {
    const key = `${row.workClass}|${row.aiTool}|${row.model}|${row.effort}`;
    const cur = bag.get(key) ?? {
      workClass: row.workClass,
      aiTool: row.aiTool,
      model: row.model,
      effort: row.effort,
      results: 0,
      passed: 0,
    };
    cur.results += 1;
    if (row.success) cur.passed += 1;
    bag.set(key, cur);
  }
  return [...bag.values()];
}

/** Fleet-wide: counts only. No user id, project, name or prompt. */
export function fleetAggregate(): Array<Omit<OutcomeSummary, never>> {
  const bag = new Map<string, OutcomeSummary>();
  for (const rows of byUser.values()) {
    for (const row of rows) {
      const key = `${row.workClass}|${row.aiTool}|${row.model}|${row.effort}`;
      const cur = bag.get(key) ?? {
        workClass: row.workClass,
        aiTool: row.aiTool,
        model: row.model,
        effort: row.effort,
        results: 0,
        passed: 0,
      };
      cur.results += 1;
      if (row.success) cur.passed += 1;
      bag.set(key, cur);
    }
  }
  return [...bag.values()];
}

export function resetOutcomesForTest(): void {
  byUser.clear();
}
