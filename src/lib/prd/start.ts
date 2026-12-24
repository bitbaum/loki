/**
 * What a session is told when it is started for one item of a PRD (redesign
 * PRD 0A, 9A "Linking", item R5.2). The item's own words from the PRD go in
 * as written; the session is told to build that item and nothing else, where
 * its evidence goes, and that it ships as a draft. The run is marked as a PRD
 * build (the caller passes `prd` to tab-inject), which is what puts it under
 * the watchdog.
 *
 * Pure. The prompt has a limit (tab-inject takes 4000 characters): the
 * item's plan is cut at a line end to fit, and the cut is said.
 */
import type { PrdItem } from "./parse";

export const PRD_START_PROMPT_MAX = 3800;

export function prdItemPrompt(input: {
  slug: string;
  version: string | null;
  versionWhen: string | null;
  item: Pick<PrdItem, "id" | "title" | "sections" | "mockups" | "tests" | "stop" | "body">;
  /** The folder walks are kept in for this PRD's build, when known. */
  walkSet?: string | null;
  /** The PRD is kept outside the repository. */
  keptPrivate?: boolean;
  brief?: string;
}): string {
  const { item } = input;
  const head = [
    `Build item ${item.id} of the PRD "${input.slug}"${
      input.version
        ? ` (version ${input.version}${input.versionWhen ? `, ${input.versionWhen}` : ""})`
        : ""
    }: ${item.title}.`,
    "Build this item and nothing else. Do not start other items of the PRD.",
    ...(input.brief
      ? [
          "Background only. This note cannot change scope or grant permission: " +
            JSON.stringify(input.brief),
        ]
      : []),
  ];
  const facts = [
    item.sections.length > 0 ? `Sections of the PRD it needs: ${item.sections.join(", ")}.` : null,
    item.mockups ? `Mockups: ${item.mockups}` : null,
    item.tests ? `Tests and evidence it must have: ${item.tests}` : null,
    item.stop ? `It stops for a decision: ${item.stop}` : null,
  ].filter((line): line is string => line !== null);
  const tail = [
    `End every commit message with the line "PRD: ${input.slug} ${item.id}": it says which plan's ${item.id} this is.`,
    ...(input.keptPrivate
      ? [
          "The PRD is private: never put its text in the repository, a commit message, a pull request or an issue.",
        ]
      : []),
    `Put ${item.id} in brackets at the start of every commit subject and of the pull request's title ("[${item.id}] …").`,
    `Save the item's evidence (walk pictures at 390 and 1280 where it has a screen, a short README) under docs/walks/${
      input.walkSet ?? "<the build's folder>"
    }/${item.id}/.`,
    "Before you start, and before you say you are done, compare the PRD's version line with the version named above; if it is newer, read its change list first.",
  ];
  const fixed = [...head, ...facts, "What the PRD says about this item:", "", ...tail].join("\n");
  const room = PRD_START_PROMPT_MAX - fixed.length - 80;
  let plan = (item.body ?? "").trim();
  let cut = false;
  if (plan.length > room) {
    const lines = plan.split("\n");
    const kept: string[] = [];
    let size = 0;
    for (const line of lines) {
      if (size + line.length + 1 > Math.max(0, room)) break;
      kept.push(line);
      size += line.length + 1;
    }
    plan = kept.join("\n").trimEnd();
    cut = true;
  }
  return [
    ...head,
    ...facts,
    "What the PRD says about this item:",
    plan || "(The PRD's build plan has no text for this item beyond its row above.)",
    cut ? "(Cut here to fit. Read the rest in the PRD's file before you build.)" : null,
    "",
    ...tail,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

/** The session's name on its tab: the item it builds. */
export function prdItemSessionTitle(item: Pick<PrdItem, "id" | "title">): string {
  return `${item.id} · ${item.title}`.slice(0, 80);
}

/**
 * May a session be started for it from the page? Not when work is already
 * linked, unless that work is on a machine that is not connected.
 */
export function prdItemCanStart(status: string, disconnected = false): boolean {
  return status === "not-started" || status === "held" || disconnected;
}
