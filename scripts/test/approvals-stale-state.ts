// /approvals says only what is still true (owner's QA, 2026-12-05):
// the count and the queue hold only proposals that can still be decided, a
// build request ends in the one next step its status allows, and the preview
// code is masked until asked for.
// Pure — no database. Run: npx tsx scripts/test/approvals-stale-state.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DRAFT_MAX_AGE_DAYS, isDraftDecidable } from "@/lib/actions/decidable";
import {
  BUILD_REQUEST_STATUSES,
  BUILD_REQUESTS,
  buildRequestNextAction,
} from "@/config/build-requests";
import { MASKED_CODE, maskedCodeView } from "@/lib/masked-code";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

let n = 0;
const t = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`✓ ${name}`);
};

const NOW = new Date("2026-12-05T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const ahead = (days: number) => ago(-days);

// ── 12a: what counts as waiting ─────────────────────────────────────────────

t("a fresh draft with no expiry can be decided", () => {
  assert.equal(isDraftDecidable({ createdAt: ago(1), expiresAt: null }, NOW), true);
  assert.equal(isDraftDecidable({ createdAt: ago(1), expiresAt: ahead(1) }, NOW), true);
});

t("a draft past its own expiry cannot, however new it is", () => {
  assert.equal(isDraftDecidable({ createdAt: ago(0.1), expiresAt: ago(0.01) }, NOW), false);
  assert.equal(isDraftDecidable({ createdAt: ago(1), expiresAt: NOW }, NOW), false);
});

t("a draft nobody answered within the limit cannot, whatever its expiry", () => {
  assert.equal(
    isDraftDecidable({ createdAt: ago(DRAFT_MAX_AGE_DAYS - 1), expiresAt: null }, NOW),
    true,
  );
  assert.equal(
    isDraftDecidable({ createdAt: ago(DRAFT_MAX_AGE_DAYS + 1), expiresAt: null }, NOW),
    false,
  );
  assert.equal(
    isDraftDecidable({ createdAt: ago(DRAFT_MAX_AGE_DAYS + 1), expiresAt: ahead(5) }, NOW),
    false,
  );
});

t("six drafts of which four lapsed read as two", () => {
  const drafts = [
    { createdAt: ago(1), expiresAt: null },
    { createdAt: ago(3), expiresAt: ahead(2) },
    { createdAt: ago(2), expiresAt: ago(1) },
    { createdAt: ago(45), expiresAt: null },
    { createdAt: ago(121), expiresAt: null },
    { createdAt: ago(10), expiresAt: ago(9) },
  ];
  assert.equal(drafts.filter((d) => isDraftDecidable(d, NOW)).length, 2);
});

t("the count and the queue read the same rows, through the one rule", () => {
  const query = read("src/db/queries/actions.ts");
  const pending = query.slice(query.indexOf("export async function getPendingActions"));
  assert.match(
    pending.slice(0, 700),
    /drafts\s*\.filter\(\(draft\) => isDraftDecidable\(draft, now\)\)/,
  );
  // The locked page's count and the unlocked queue: one reader, no second query.
  const page = read("src/app/(app)/inbox/approvals/page.tsx");
  assert.match(page, /const pendingCount = \(await getPendingActions\(userId\)\)\.length;/);
  assert.match(read("src/components/today/ActionQueueCard.tsx"), /getPendingActions\(userId\)/);
  // The cron retires on the same age the reader hides at.
  assert.match(
    read("src/app/api/crons/check-pending-approvals/route.ts"),
    /import \{ DRAFT_MAX_AGE_DAYS \} from "@\/lib\/actions\/decidable";/,
  );
});

// ── 12b: one next step per build request ────────────────────────────────────

const PROJECT = "11111111-2222-4333-8444-555555555555";
const PREVIEW = "https://fresh-site.example.test";
const request = (
  status: (typeof BUILD_REQUEST_STATUSES)[number],
  over: { projectId?: string | null; previewUrl?: string | null } = {},
) => ({ status, projectId: PROJECT, previewUrl: PREVIEW, ...over });

t("waiting: the decision is the step", () => {
  assert.deepEqual(buildRequestNextAction(request("waiting")), { kind: "decide" });
});

t("building: watch it build", () => {
  assert.deepEqual(buildRequestNextAction(request("building")), {
    kind: "watch",
    label: "Watch it build",
    href: BUILD_REQUESTS.watchPath(PROJECT),
    external: false,
  });
  assert.equal(buildRequestNextAction(request("building", { projectId: null })), null);
});

t("ready: open what was built, or its project when there is no address", () => {
  assert.deepEqual(buildRequestNextAction(request("ready")), {
    kind: "open",
    label: "Open it",
    href: PREVIEW,
    external: true,
  });
  const noPreview = buildRequestNextAction(request("ready", { previewUrl: null }));
  assert.equal(noPreview?.kind, "project");
  assert.equal(
    buildRequestNextAction(request("ready", { previewUrl: null, projectId: null })),
    null,
  );
});

t("failed: the project, where the stopped run is; none when it never got one", () => {
  assert.deepEqual(buildRequestNextAction(request("failed")), {
    kind: "project",
    label: "Open the project",
    href: BUILD_REQUESTS.projectPath(PROJECT),
    external: false,
  });
  assert.equal(buildRequestNextAction(request("failed", { projectId: null })), null);
});

t("declined: nothing left to do", () => {
  assert.equal(buildRequestNextAction(request("declined")), null);
});

t("only a build in progress is watched, and no copy says tap or click", () => {
  for (const status of BUILD_REQUEST_STATUSES) {
    const next = buildRequestNextAction(request(status));
    const watches =
      next !== null &&
      next.kind !== "decide" &&
      (next.kind === "watch" || /watch/i.test(next.href));
    assert.equal(watches, status === "building", status);
    if (next && next.kind !== "decide") assert.doesNotMatch(next.label, /\b(tap|click)\b/i);
  }
});

t("the row draws that one step and states no button of its own", () => {
  const row = read("src/components/build-requests/BuildRequestQueue.tsx");
  const approved = row.slice(row.indexOf("function ApprovedBuild"));
  assert.match(approved, /const next = buildRequestNextAction\(r\);/);
  assert.equal((approved.match(/ui-btn-(primary|secondary)/g) ?? []).length, 1);
  assert.doesNotMatch(row, /Watch it build/);
  assert.doesNotMatch(row, /watchPath/);
});

// ── 19: the preview code is masked until asked for ──────────────────────────

t("hidden: dots that do not give the length away, and the code nowhere", () => {
  for (const code of ["kmtpqr", "a-much-longer-access-code"]) {
    const view = maskedCodeView(code, false, "preview code");
    assert.equal(view.text, MASKED_CODE);
    assert.equal(view.button, "Show");
    assert.equal(view.copyable, false);
    assert.ok(!JSON.stringify(view).includes(code), "no field carries the hidden code");
    assert.equal(view.buttonLabel, "Show the preview code");
    assert.equal(view.textLabel, "The preview code is hidden");
  }
});

t("shown: the code itself, copyable, and the way to hide it again", () => {
  const view = maskedCodeView("kmtpqr", true, "preview code");
  assert.equal(view.text, "kmtpqr");
  assert.equal(view.button, "Hide");
  assert.equal(view.buttonLabel, "Hide the preview code");
  assert.equal(view.copyable, true);
});

t(
  "the component starts hidden, toggles with a pressed button, and keeps the code out of attributes",
  () => {
    const src = read("src/components/build-requests/MaskedCode.tsx");
    assert.match(src, /useState\(false\)/);
    assert.match(src, /aria-pressed=\{shown\}/);
    assert.match(src, /aria-label=\{view\.buttonLabel\}/);
    assert.match(src, /\{view\.text\}/);
    assert.doesNotMatch(src, /title=/);
    assert.doesNotMatch(src, /aria-label=\{[^}]*\bcode\}/, "the code is never an aria-label");
    // The code is drawn only through the view, which hides it; the one other
    // use is the clipboard write, offered only when it is shown.
    assert.match(src, /\{view\.copyable && \(/);
    assert.equal((src.match(/\{code\}/g) ?? []).length, 0);
  },
);

t("the approvals row shows the code only through the mask", () => {
  const row = read("src/components/build-requests/BuildRequestQueue.tsx");
  assert.match(row, /<MaskedCode code=\{r\.accessCode\} what="preview code" \/>/);
  assert.doesNotMatch(row, /code \$\{r\.accessCode\}/);
  assert.doesNotMatch(row, /\{r\.accessCode\}(?! what=)/);
});

console.log(`\n${n} checks passed`);
