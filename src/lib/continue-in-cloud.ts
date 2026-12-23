/**
 * "Continue in the cloud": a session on this computer moves to the cloud
 * builder, so the work goes on when the laptop sleeps, shuts or loses its
 * network.
 *
 * Why: on 2026-12-07 the owner wanted to go from the desk to bed to the bus
 * without the work stopping with the laptop: "easily flowing from my phone to
 * my computer, from home to bus, from computer being on to computer being
 * off." A PTY cannot move between machines, but the work can: the code moves
 * through git and the hand-off through the pushed work. Raw conversation and
 * terminal screens are not sent automatically.
 *
 * Two halves, both queued at once:
 *
 *   1. To this computer (only when it is connected): one message into the
 *      running agent, asking it to commit everything to a named branch, push
 *      it, and write where it stands in the last commit's message. The agent
 *      has git and knows its own work; no new runner code is needed.
 *   2. To the cloud: a dispatch for the same project that fetches that
 *      branch, waiting for it to appear (the laptop may still be pushing),
 *      reads the hand-off, and goes on. When the branch never comes (the
 *      laptop was already off) it inspects the latest pushed state and says so.
 *
 * Pure parts here (names and prompts) are tested in
 * scripts/test/continue-in-cloud.ts; the DB half is `continueInCloud`.
 */

/** How long the cloud agent waits for the laptop's push before going on. */
export const HANDOFF_WAIT_MINUTES = 10;

/** A branch name git accepts, unique per hand-off: `loki/continue/<tab>-<utc>`. */
export function handoffBranch(tab: string, now: Date): string {
  const slug =
    tab
      .toLowerCase()
      .replace(/~[0-9a-f]+$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "session";
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "")
    .replace("T", "-");
  return `loki/continue/${slug}-${stamp}`;
}

/** What the agent on this computer is asked to do before it stops. */
export function localHandoffPrompt(branch: string): string {
  return [
    "The owner is moving this session to the cloud builder. Before anything else:",
    `1. Commit ALL your work, including unfinished changes, to a new branch named \`${branch}\` (create it from where you are).`,
    "2. Make the last commit's message the hand-off: what you were doing, what is done, what is left, and the exact next step.",
    `3. Push it: \`git push -u origin ${branch}\`.`,
    `4. Reply with one line: HANDED OFF ${branch}. Then stop working on this task; the cloud continues it.`,
    "Do not open a pull request for this branch.",
  ].join("\n");
}

/** What the cloud agent is told. */
export function cloudContinuePrompt(input: {
  branch: string;
  /** This computer was connected, so a push is on its way. */
  handoffAsked: boolean;
}): string {
  const { branch } = input;
  const parts = [
    "You are continuing work the owner started in a session on their own computer. They moved it to the cloud so it keeps going while the computer is off.",
    "",
  ];
  if (input.handoffAsked) {
    parts.push(
      `The agent on their computer was asked to push everything to the branch \`${branch}\` with a hand-off in the last commit's message. First:`,
      `1. Wait for it: run \`git fetch origin ${branch}\` every 30 seconds for up to ${HANDOFF_WAIT_MINUTES} minutes until it succeeds.`,
      `2. When it arrives: \`git checkout -B ${branch} FETCH_HEAD\`, read \`git log -1\` (the hand-off) and \`git log --stat -5\`, then continue from the next step it names.`,
      `3. If it never arrives, the computer went off before it could push. Start from the newest work that was pushed (\`git fetch origin\`, then look at the most recently updated branches), create \`${branch}\` from it, inspect the available repository evidence before deciding what can safely continue.`,
    );
  } else {
    parts.push(
      "Their computer is not connected, so nothing more will be pushed from it.",
      `Start from the newest work that was pushed (\`git fetch origin\`, then look at the most recently updated branches), create \`${branch}\` from it, inspect the available repository evidence before deciding what can safely continue.`,
    );
  }
  parts.push(
    "",
    "Keep working on that branch and push as you go. When the work is finished, open a pull request as the project's rules say.",
    "Your first message to the owner says in one sentence where you picked up and what you do next.",
  );
  return parts.join("\n");
}

/** Why a session cannot be continued in the cloud, or null when it can. */
export function continueRefusal(input: {
  cloudBuilderAllowed: boolean;
  cloudOnline: boolean;
  project: { gitCloneable: boolean } | null;
}): { status: 403 | 404 | 409; error: string } | null {
  if (!input.cloudBuilderAllowed)
    return { status: 403, error: "The cloud builder is not part of this account yet." };
  if (!input.project) return { status: 404, error: "This session is not one of your projects." };
  if (!input.project.gitCloneable)
    return {
      status: 409,
      error:
        "This project's files are only on your computer. Connect it to a git repository and it can continue in the cloud.",
    };
  if (!input.cloudOnline)
    return { status: 409, error: "The cloud builder is offline right now. Try again in a minute." };
  return null;
}
