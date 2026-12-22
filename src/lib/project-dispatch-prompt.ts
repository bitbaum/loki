/**
 * What a one-click dispatch actually asks the agent to do.
 *
 * Lives here rather than in the route because it is domain logic, not HTTP —
 * and because a route file cannot export anything but its handlers, so while it
 * sat there the prompts were untestable. They are the product: every "Make it
 * happen" run is only as good as this text.
 *
 * The bitbaum house rules (lib/fleet-brief) are NOT added here, and nowhere
 * else on the way to the agent either: the prompt assemblers stopped pasting
 * the fleet catalogue into every task, because it buried the requested change
 * (scripts/test/dispatch-does-not-inject-fleet-catalog.ts). An agent reads the
 * repository's AGENTS.md and looks the fleet registers up when it needs them.
 */
import { HEALTH_SIGNAL_BASE } from "@/components/projects/project-detail-types";
import type { ProjectDossier } from "@/db/queries/project-dossier";
import { MINUTE_MS } from "@/lib/constants/time";
import { answer, cleanDescription } from "@/lib/project-display";
import { factReachesAgent, signalIsLive } from "@/lib/project-signals";
import type { ProjectDispatchKind } from "@/lib/project-dispatch";
import { fixNoteInstruction } from "@/lib/feedback/fix-note";

export type ComposedPrompt = { prompt: string; error?: never } | { prompt?: never; error: string };

/**
 * Appended to every dispatch kind — the standing terms of any dispatched run.
 *
 * The shipping clause is not boilerplate. A kickoff run built Zeitkastli's
 * entire first milestone (schema, migration, map picker, upload, tests, all
 * green) and left it sitting in `git status` while its session ended; it was
 * found stranded 13 hours later, and only because someone went looking. The
 * old prompt said "commit it" once, buried inside an "if the repository is
 * empty" clause — so for a seeded repo it never applied at all. Work that is
 * not pushed is work nobody can see, review, or build on.
 */
/**
 * How a run ships its work.
 *
 * An ordinary dispatch ships by itself: a green pull request merges and
 * deploys. A run that builds a handed-over PRD does not. Its pull requests go
 * into `main` as drafts, behind the hold label, and merge only with green
 * checks and the owner's approval where required. The old `next` branch is
 * retired. Telling such a run to turn on auto-merge would ask it for the one
 * thing it must never do, so that sentence is not given to it.
 */
export type DispatchShipping = "auto-merge" | "prd-build";

const SHIP_AUTO_MERGE =
  "Ship it: commit on a branch, push it, open a PR, and enable auto-merge on it (`gh pr merge --auto --squash`) before your run ends — CI is the reviewer, and a green PR merges and deploys without anyone pressing a button. Work left uncommitted in the workspace does not exist.";

const SHIP_PRD_BUILD =
  "Ship it: commit on a branch whose name carries the item's ID, push it, and open a draft pull request into `main` with the ID at the start of its title and the hold label, before your run ends. Group the jobs of one deployable unit into that one pull request, with a separate commit per batch. Do not merge it, do not turn on automatic merging and do not deploy. Work left uncommitted in the workspace does not exist.";

/** The shipping rule for a run that builds a PRD item, for a custom prompt. */
export function prdBuildClosing(): string {
  return SHIP_PRD_BUILD;
}

export function dispatchClosing(
  dod: string | null,
  options: { shipping?: DispatchShipping } = {},
): string {
  return [
    dod
      ? `Definition of done: ${dod}`
      : "Verify your work before claiming done — run the relevant tests or exercise the change.",
    options.shipping === "prd-build" ? SHIP_PRD_BUILD : SHIP_AUTO_MERGE,
    // The walkthrough is not only for visitor feedback: the owner watching a
    // project run wants the same account an engineer gives — what changed,
    // why, what it helps, what it costs — and Watch plays it from the pull
    // request once the run is done (2026-10-17).
    fixNoteInstruction(),
    "Record what you actually did (with evidence) in your final session handoff.",
  ].join(" ");
}

export function composeDispatchPrompt(
  kind: ProjectDispatchKind,
  signalKey: string | undefined,
  dossier: ProjectDossier,
  /**
   * Kickoff only: the "Built from" plan (lib/kit-plan/prompt.ts) — which fleet
   * packages this site is wired with, and for client work, whose tokens it
   * wears. Rendered by the caller, which holds the live catalogue; this
   * function stays pure.
   */
  extras: {
    builtFrom?: string;
    pr?: number;
    branch?: string;
    /** "prd-build" for a run that is part of a handed-over PRD. */
    shipping?: DispatchShipping;
  } = {},
): ComposedPrompt {
  const attrs = dossier.detail.attrs;
  const name = dossier.detail.project.name;
  const dodRaw = answer(attrs.definition_of_done);
  const dod =
    dodRaw && factReachesAgent(dodRaw, dossier.detail.attrMeta?.definition_of_done?.source ?? null)
      ? dodRaw
      : null;
  const closing = dispatchClosing(dod, { shipping: extras.shipping });

  if (kind === "fix_signal") {
    const signal = HEALTH_SIGNAL_BASE.find((s) => s.key === signalKey);
    const issue = signal ? answer(attrs[signal.key]) : null;
    if (!signal || !issue) return { error: "That issue is no longer recorded on the profile." };
    if (!signalIsLive(dossier.detail.attrMeta, signal.key, issue)) {
      return {
        error:
          "That note is an import or a retired claim. It is not a live issue — clear it, or rewrite it if it is still true.",
      };
    }
    return {
      prompt: `Fix this called-out issue on ${name}.\n\n${signal.label.toUpperCase()}: ${issue}\n\nScope: fix exactly this issue — no unrelated refactors. ${closing}`,
    };
  }

  if (kind === "fix_main" || kind === "fix_pr" || kind === "rebase_pr" || kind === "push_branch") {
    return composeInFlightPrompt(kind, name, extras, closing);
  }

  if (kind === "kickoff") {
    const description = cleanDescription(dossier.detail.project.description);
    // Creation order is the build order — the list itself is sorted by progress
    // for the human reading it, which on a fresh roadmap says nothing.
    const milestones = [...dossier.detail.linkedGoals].sort(
      (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
    );
    const target = milestones.find((goal) => (goal.progress ?? 0) < 100) ?? null;
    // Brief from the project description and profile; when a roadmap exists,
    // aim at the next open milestone.
    if (!description && !target) {
      return { error: "Describe the project first — there is nothing to brief an agent with." };
    }

    const meta = dossier.detail.attrMeta;
    const profile = (
      [
        ["Mission", "mission", attrs.mission],
        ["Problem", "problem", attrs.problem],
        ["Solution", "solution", attrs.solution],
        ["Distribution", "distribution", attrs.distribution],
        ["Go-to-market", "gtm", attrs.gtm],
        ["Stack", "stack", attrs.stack],
        ["Architecture", "architecture", attrs.architecture],
        ["Conventions", "conventions", attrs.conventions],
      ] as Array<[string, string, string | undefined]>
    )
      // answer(), not truthiness: a field the extractor filled with "Unknown"
      // must not reach the agent as "STACK: Unknown". An imported snapshot or
      // a retired sentence must not reach it either.
      .map(([label, key, value]) => {
        const text = answer(value);
        if (!text || !factReachesAgent(text, meta?.[key]?.source ?? null)) return null;
        return `${label.toUpperCase()}: ${text}`;
      })
      .filter((row): row is string => row !== null);

    const roadmap = milestones.map(
      (goal, i) => `${i + 1}. ${goal.title}${goal.description ? ` — ${goal.description}` : ""}`,
    );

    return {
      prompt: [
        `Start building ${name}. This project is being kicked off — treat the repository as possibly empty.`,
        description ? `\nWHAT IT IS: ${description}` : "",
        profile.length > 0 ? `\n${profile.join("\n")}` : "",
        roadmap.length > 0
          ? `\nBUILD ROADMAP (tracked as this project's goals):\n${roadmap.join("\n")}`
          : "",
        extras.builtFrom ? `\n${extras.builtFrom}` : "",
        target
          ? `\nYOUR TARGET THIS RUN: ${target.title}${target.description ? `\n${target.description}` : ""}`
          : "\nYOUR TARGET THIS RUN: get the project to its first working, runnable state (a real site or app the person can open).",
        `\nScope: deliver that target only — do not attempt the whole roadmap in one run. If the repository is empty, scaffold the minimum that makes the target real and runnable. ${closing}`,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  if (kind === "next_step") {
    const fromLog = answer(dossier.detail.devLog?.at(-1)?.next);
    const fromAttr = answer(attrs.next_step);
    const next =
      fromLog ??
      (fromAttr && factReachesAgent(fromAttr, dossier.detail.attrMeta?.next_step?.source ?? null)
        ? fromAttr
        : null);
    if (!next) return { error: "No queued next step to dispatch." };
    return {
      prompt: `Execute the queued next step for ${name}:\n\n${next}\n\n${closing}`,
    };
  }

  const timedOut = dossier.runs
    .filter((run) => run.finishedAt && run.outcome === "timeout")
    .slice(0, 5)
    .map(
      (run) =>
        `- ${run.startedAt.toISOString().slice(0, 10)}: "${run.intent}" ran ~${Math.round(((run.finishedAt as Date).getTime() - run.startedAt.getTime()) / MINUTE_MS)}m then timed out`,
    );
  if (timedOut.length === 0) return { error: "No timed-out runs to diagnose." };
  return {
    prompt: `Diagnose why dispatched agent runs for ${name} keep timing out instead of finishing:\n\n${timedOut.join("\n")}\n\nInvestigate the workspace state (does the checkout exist and build? are handoffs being written? is the agent stalling on a prompt?), identify the most likely root cause, and fix what you can. ${closing}`,
  };
}

/**
 * In flight's unblockers. Each names ONE change by number or branch — never
 * free text from the page — and tells the agent to read the failure itself,
 * because the check's own log is the evidence, not our one-line summary of it.
 */
function composeInFlightPrompt(
  kind: "fix_main" | "fix_pr" | "rebase_pr" | "push_branch",
  name: string,
  extras: { pr?: number; branch?: string },
  closing: string,
): ComposedPrompt {
  if (kind === "fix_main") {
    return {
      prompt: `Several open pull requests on ${name} fail their check. That is usually ONE cause: the default branch itself is red, or the check broke.\n\nFind the shared cause: run the repository's verify on the default branch, then read the failure log of two of the failing pull requests. Fix the cause once, on its own branch and pull request. Do not touch the failing pull requests themselves — once the cause is fixed they are re-checked. ${closing}`,
    };
  }
  if (kind === "push_branch") {
    if (!extras.branch) return { error: "Name the branch to push." };
    return {
      prompt: `The branch \`${extras.branch}\` of ${name} has commits that exist only on this computer.\n\nLook at what it contains. If it is real work: rebase it on the default branch, run verify, push it and open a pull request that says what it does. If it is an abandoned experiment, say so and push nothing. Never force-push a branch someone else may hold. ${closing}`,
    };
  }
  if (!extras.pr) return { error: "Name the pull request." };
  if (kind === "rebase_pr") {
    return {
      prompt: `Pull request #${extras.pr} on ${name} conflicts with the default branch.\n\nCheck out its branch, bring it up to date with the default branch, resolve the conflicts keeping the intent of both sides, run verify, and push. If the change has been made obsolete by what landed, close the pull request with a comment that says why. ${closing}`,
    };
  }
  return {
    prompt: `Pull request #${extras.pr} on ${name} failed its check.\n\nRead the check's failure log first (\`gh pr checks ${extras.pr}\` and the commit statuses on its head). Decide whether the change is wrong or the default branch moved under it. Fix exactly that on the pull request's own branch, run verify, and push. If the change is no longer wanted, close it with a comment that says why. ${closing}`,
  };
}
