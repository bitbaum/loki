/**
 * Start the one session that improves an app, or answer the one that is going
 * (R16.3). The parts that touch the outside are handed in, so the rule "one
 * run per app, on the owner's own AI plan" is tested without a machine.
 */
import { improveBrief, type ImproveApp } from "@/lib/improve/brief";

export type ImproveAnswer =
  { ok: true; href: string; started: boolean } | { ok: false; error: string };

export type ImproveParts = {
  latest: () => Promise<{ href: string; open: boolean } | null>;
  /** The run would be paid from the owner's own plan or key, not Loki's key. */
  ownPlan: () => Promise<boolean>;
  start: (brief: string) => Promise<{ runId: string; href: string } | { error: string }>;
  record: (run: { runId: string; href: string }) => Promise<void>;
};

/** Two presses at once are one press: the second waits for the first's answer. */
const starting = new Map<string, Promise<ImproveAnswer>>();

export function improveOnce(app: ImproveApp, parts: ImproveParts): Promise<ImproveAnswer> {
  const going = starting.get(app.project);
  if (going) return going.then((a) => (a.ok ? { ...a, started: false } : a));
  const answer = begin(app, parts).finally(() => starting.delete(app.project));
  starting.set(app.project, answer);
  return answer;
}

async function begin(app: ImproveApp, parts: ImproveParts): Promise<ImproveAnswer> {
  const last = await parts.latest();
  if (last?.open) return { ok: true, href: last.href, started: false };
  if (!(await parts.ownPlan()))
    return {
      ok: false,
      error:
        "This runs only on your own AI plan. Choose it in Settings › AI tools and models, then press again.",
    };
  const run = await parts.start(improveBrief(app));
  if ("error" in run) return { ok: false, error: run.error };
  await parts.record(run);
  return { ok: true, href: run.href, started: true };
}
