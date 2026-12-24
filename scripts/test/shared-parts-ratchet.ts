// Words and parts a person sees come from one place, and copies may not grow.
// Each number below may fall, never rise: when it falls, lower it here.
// Run: npx tsx scripts/test/shared-parts-ratchet.ts
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import ts from "typescript";

const files = globSync("src/{app,components,config,hooks}/**/*.{ts,tsx}").filter(
  (f) => !f.startsWith("src/app/api/"),
);
const source = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

/** Prompts, dated history and names of code paths: nobody reads them as interface text. */
const NOT_INTERFACE =
  /config\/(prompt-library|changelog|telemetry-paths|preview-brief|usage-surfaces|kit-plan|operating-principles|ai-forms|model-registry|project-attrs|project-templates|mcp|fleet-site-copy|loki-suggested-actions|demo)\.ts$/;

/** A dash that joins two sentences. A lone "—" is an empty cell, "“—”" speaks of one. */
function joiningDashes(file: string, text: string): string[] {
  const found: string[] = [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    const words =
      ts.isStringLiteralLike(node) ||
      ts.isJsxText(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
        ? node.text
        : "";
    // "`… — ${value}`": the words after the dash are a value.
    const beforeValue =
      (ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) && /—\s+$/.test(words);
    if (beforeValue || /[\p{L}\p{N}.,)”]\s+—|—\s+[\p{L}“]/u.test(words))
      found.push(`${file}: ${words.trim()}`);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

const dashes = [...source].flatMap(([file, text]) =>
  text.includes("—") && !NOT_INTERFACE.test(file) ? joiningDashes(file, text) : [],
);
assert.deepEqual(dashes, [], "write two sentences, a colon or a comma; not a long dash");

const count = (pattern: RegExp, except: RegExp) =>
  [...source].reduce(
    (n, [file, text]) =>
      except.test(file) ? n : n + (text.match(new RegExp(pattern, "g"))?.length ?? 0),
    0,
  );

/** The class words written on an element; null when it has none or gets them from elsewhere. */
function classWords(el: ts.JsxOpeningLikeElement, sf: ts.SourceFile): string | null {
  for (const p of el.attributes.properties)
    if (ts.isJsxAttribute(p) && p.name.getText(sf) === "className") {
      const text = p.initializer?.getText(sf) ?? "";
      return /["'`]/.test(text) ? text : null;
    }
  return null;
}

/** Buttons and chips drawn from plain utilities instead of a shared class. */
function drawnByHand(file: string, text: string): [buttons: number, chips: number] {
  let buttons = 0;
  let chips = 0;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const words = classWords(node, sf);
      if (words && !/\b(ui|ck|th)-|\bsr-only\b/.test(words)) {
        if (tag === "button") buttons++;
        else if (
          /^(span|a|Link)$/.test(tag) &&
          /\brounded(-\w+)?\b/.test(words) &&
          /\bpx-/.test(words) &&
          /\btext-(xs|sm|micro|meta)\b/.test(words)
        )
          chips++;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [buttons, chips];
}

/** The hand-drawn [buttons, chips] left in each file. A number may only fall; no file may be added. */
const DRAWN: Record<string, readonly [number, number]> = {
  "src/components/atlas/SiteGuides.tsx": [6, 0],
  "src/components/auth/SignUpForm.tsx": [1, 0],
  "src/components/control-view/ControlView.tsx": [1, 0],
  "src/components/goals/goal-milestone-helpers.tsx": [1, 0],
  "src/components/inbox/WhatHappened.tsx": [1, 0],
  "src/components/loki/ChatTurnEnhancements.tsx": [0, 1],
  "src/components/loki/LokiWorkspace.tsx": [1, 0],
  "src/components/loki/ThreadHeader.tsx": [1, 0],
  "src/components/models/AutoRouting.tsx": [1, 0],
  "src/components/onboarding/repo-list.tsx": [0, 1],
  "src/components/projects/BusinessPlanSection.tsx": [1, 0],
  "src/components/projects/OwnDomainButton.tsx": [1, 0],
  "src/components/projects/ProjectContextEditor.tsx": [1, 0],
  "src/components/projects/ProjectFeedbackSection.tsx": [1, 0],
  "src/components/projects/ProjectInlineEditors.tsx": [1, 0],
  "src/components/projects/ProjectKickoff.tsx": [1, 0],
  "src/components/projects/ProjectPlanSection.tsx": [1, 0],
  "src/components/prompts/PromptPicker.tsx": [1, 0],
  "src/components/settings/BeaconSettings.tsx": [1, 0],
  "src/components/settings/LocationSettings.tsx": [1, 0],
  "src/components/shell/AskLokiButton.tsx": [0, 1],
  "src/components/shell/OrangeCatConnectBanner.tsx": [1, 0],
  "src/components/system/JobDetail.tsx": [3, 0],
  "src/components/system/ScheduledJobsCard.tsx": [1, 0],
  "src/components/today/ActionButtons.tsx": [1, 0],
  "src/components/today/FulfillCommitmentButton.tsx": [1, 0],
  "src/components/today/HabitRow.tsx": [2, 0],
  "src/components/today/LogConversationButton.tsx": [2, 0],
  "src/components/today/StickyNoteList.tsx": [1, 0],
  "src/components/walkthrough/MockScreen.tsx": [1, 3],
  "src/components/walkthrough/WalkthroughView.tsx": [3, 0],
  "src/components/workspace/WorkspaceLocalPanes.tsx": [2, 0],
  "src/components/workspace/WorkspaceRightCanvas.tsx": [19, 0],
};
for (const [file, text] of source) {
  if (!file.endsWith(".tsx") || file.startsWith("src/components/ui/")) continue;
  const now = drawnByHand(file, text);
  if (process.argv.includes("--print") && now[0] + now[1] > 0)
    console.log(`  "${file}": [${now.join(", ")}],`);
  const most = DRAWN[file] ?? [0, 0];
  ["buttons: use ui-btn-* or a shared part", "chips: use ui-tag or ui-chip-*"].forEach(
    (what, i) => {
      assert.ok(now[i]! <= most[i]!, `${file}: ${now[i]} (at most ${most[i]}) hand-drawn ${what}`);
      assert.ok(
        now[i]! >= most[i]!,
        `${file}: write [${now.join(", ")}] here, it fell from [${most.join(", ")}]`,
      );
    },
  );
}

const RATCHET = [
  {
    what: "meters drawn by hand; use ProgressBar",
    now: count(/style=\{\{ width: `/, /components\/(ui\/progress-bar|terminal\/)/),
    most: 0,
  },
  {
    what: "section titles drawn by hand; use Section or SectionHeading",
    now: count(/className="ui-project-section-title/, /components\/ui\//),
    most: 0,
  },
];
for (const { what, now, most } of RATCHET) {
  assert.ok(now <= most, `${now} (at most ${most}) ${what}`);
  assert.ok(now >= most, `${what}: now ${now}, lower the number here from ${most}`);
}
console.log("shared-parts-ratchet: ok");
