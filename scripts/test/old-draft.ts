/** Old unsent words are dated and never leave on a stray Enter (R37). */
import assert from "node:assert/strict";
import fs from "node:fs";
import { isOldDraft, oldDraftWords, unsentLine } from "@/lib/old-draft";

const store = new Map<string, string>();
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
};

async function main() {
  const { clearDraft, draftWrittenAt, getDraft, setDraft } = await import("@/lib/draft-storage");
  setDraft("loki", "fix the header");
  const at = draftWrittenAt("loki")!;
  assert.ok(Math.abs(Date.now() - at) < 5_000, "the card's draft knows when it was written");
  assert.equal(isOldDraft(at, at + 11 * 3_600_000), false);
  assert.equal(isOldDraft(at, at + 13 * 3_600_000), true);
  setDraft("loki", "");
  assert.equal(draftWrittenAt("loki"), null);
  setDraft("loki", "again");
  clearDraft("loki");
  assert.equal(getDraft("loki"), "");
  assert.equal(store.size, 0, "clearing leaves nothing behind");

  assert.match(oldDraftWords(at, false), /^Draft from .+, not sent\.$/);
  assert.match(oldDraftWords(at, true), /not sent\. Press send again to send it\.$/);
  assert.equal(oldDraftWords(null, false), "An older draft, not sent.");

  const row = (text: string, faint = false) => ({ text, faint });
  assert.equal(
    unsentLine([
      row("• Done."),
      row("› Read the incident brief and dispatch"),
      row("  gpt-6.2-sol medium"),
    ]),
    "Read the incident brief and dispatch",
  );
  assert.equal(unsentLine([row("│ > run the tests │")]), "run the tests");
  assert.equal(unsentLine([row("› Ask Codex to do anything", true)]), null, "an example");
  assert.equal(unsentLine([row("❯ 1. Yes"), row("  2. No")]), null, "a list of answers");
  assert.equal(unsentLine([row("❯ "), row("  ? for shortcuts")]), null, "an empty line");

  // Every box that keeps words asks the one guard before it sends.
  for (const [file, ask] of [
    ["src/components/loki/Composer.tsx", "age.hold()"],
    ["src/components/terminal/SessionComposer.tsx", "age.hold()"],
    ["src/components/control/prompt-input.tsx", "age.hold()"],
    ["src/components/terminal/TerminalView.tsx", "oldLineRef.current(keys)"],
  ] as const)
    assert.ok(fs.readFileSync(file, "utf8").includes(ask), `${file} holds an old draft`);
  console.log("old-draft: ok");
}
void main();
