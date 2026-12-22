/**
 * What earlier runs say about a model (R93 learning), as evidence for the
 * router. Read from this account's own finished runs; no prompt, project or
 * name is part of it. Pure: db/queries/routing-evidence reads the counts.
 */
import { AUTO_MODE, type Evidence, type WorkClass } from "@/lib/auto-mode/router";

export type OutcomeCount = {
  workClass: string | null;
  aiTool: string;
  model: string | null;
  results: number;
  passed: number;
};

const CLASSES = Object.keys(AUTO_MODE.efforts) as WorkClass[];

/** The effort a run used is not recorded, so its result counts for the model at any effort. */
export function evidenceFrom(counts: readonly OutcomeCount[]): Evidence[] {
  return counts.flatMap((c): Evidence[] => {
    const workClass = CLASSES.find((k) => k === c.workClass);
    if (!workClass || !c.model || c.results <= 0) return [];
    return [
      {
        aiTool: c.aiTool,
        model: c.model,
        effort: null,
        workClass,
        results: c.results,
        passed: c.passed / c.results,
      },
    ];
  });
}
