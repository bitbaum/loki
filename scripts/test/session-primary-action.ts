// The terminal page's ONE primary button: Send when idle, Stop while the agent
// works, Reply when it asks — the same in the chat, terminal and browser views,
// with the status word taken from the run-status SSOT (CANONICAL_LABEL).
//
// Live on 2026-12-01 the chat view showed "Queue a message" over a stop square
// while the terminal view showed "Message Claude" over a send arrow, for one
// session at one moment.
// Run: npx tsx scripts/test/session-primary-action.ts
import assert from "node:assert/strict";
import {
  screenRowLabel,
  PRIMARY_LABEL,
  primaryAction,
  replyAsks,
  sessionCanonicalState,
  sessionStateWord,
} from "@/lib/session-primary-action";
import { CANONICAL_LABEL } from "@/lib/feedback/canonical-status";
import { screenActions, screenWaitsOnYou } from "@/lib/terminal-commands";

// --- the state ----------------------------------------------------------------
assert.equal(sessionCanonicalState({ stream: null }), null, "nothing reported: no word");
assert.equal(sessionCanonicalState({ stream: "idle" }), null, "open and quiet: no word");
assert.equal(
  sessionCanonicalState({ stream: "done" }),
  null,
  "a finished turn is not Done: Done needs PR, merge, deploy and a live page",
);
assert.equal(sessionCanonicalState({ stream: "working" }), "working");
assert.equal(sessionCanonicalState({ stream: "needs-you" }), "needs_you");

// The log outranks the stream for the tab it reads.
assert.equal(
  sessionCanonicalState({ stream: "idle", transcript: { working: true, asking: false } }),
  "working",
  "the log sees the turn start before the stream does",
);
assert.equal(
  sessionCanonicalState({ stream: "working", transcript: { working: false, asking: false } }),
  null,
  "the log saw the turn end; a stream still saying working is behind",
);
assert.equal(
  sessionCanonicalState({ stream: "needs-you", transcript: { working: true, asking: false } }),
  "working",
  "a turn in progress outranks a stale 'blocked on you'",
);
assert.equal(
  sessionCanonicalState({ stream: "idle", transcript: { working: false, asking: true } }),
  "needs_you",
  "an answer that ends in a question needs you",
);
assert.equal(
  sessionCanonicalState({ stream: "needs-you", transcript: { working: false, asking: false } }),
  "needs_you",
  "a handoff blocked on you still needs you once the turn ended",
);
assert.equal(
  sessionCanonicalState({ stream: "working", screenAsks: true }),
  "needs_you",
  "a menu on the screen is a question, even while the stream says working",
);

// --- the word comes from the SSOT -----------------------------------------------
assert.equal(sessionStateWord("working"), CANONICAL_LABEL.working);
assert.equal(sessionStateWord("needs_you"), CANONICAL_LABEL.needs_you);
assert.equal(sessionStateWord(null), null);

// --- the button -----------------------------------------------------------------
assert.equal(primaryAction(null, false), "send", "idle: Send");
assert.equal(primaryAction(null, true), "send");
assert.equal(primaryAction("working", false), "stop", "working, empty box: Stop");
assert.equal(
  primaryAction("working", true),
  "send",
  "working, words typed: Send (the agent queues them)",
);
assert.equal(primaryAction("needs_you", false), "reply", "asking: Reply");
assert.equal(primaryAction("needs_you", true), "reply");
assert.deepEqual(PRIMARY_LABEL, { send: "Send", stop: "Stop", reply: "Reply" });

// --- is the agent asking? -------------------------------------------------------
assert.equal(replyAsks("Pushed the fix. Should I also update the docs?"), true);
assert.equal(replyAsks("Which one do you want?\n\n"), true, "trailing blank lines ignored");
assert.equal(replyAsks("Want me to open the PR?**"), true, "markdown emphasis after the ?");
assert.equal(replyAsks("Done — the PR is #12."), false);
assert.equal(replyAsks("Is it fine? I went ahead and merged it."), false, "only the last line");
assert.equal(replyAsks("See https://example.com/search?"), false, "a URL's ? is not a question");
assert.equal(replyAsks(null), false);

// --- is the screen asking? -------------------------------------------------------
assert.equal(
  screenWaitsOnYou(screenActions(["Allow this edit?", "❯ 1. Yes", "  2. No"], "claude")),
  true,
  "a permission menu waits on you",
);
assert.equal(
  screenWaitsOnYou(screenActions(["Invalid API key · Please run /login"], "claude")),
  true,
  "a signed-out agent waits on you",
);
assert.equal(
  screenWaitsOnYou(screenActions(["Context left until auto-compact: 4%"], "claude")),
  false,
  "a nearly full memory is advice, not a question",
);
assert.equal(screenWaitsOnYou([]), false);

// One session, one answer (owner, 2026-12-02: the Heidi lane's Chat said
// "Claude is working" while its terminal said "not responding").
{
  const heidi = sessionCanonicalState({ stream: "working", transcript: null });
  const word = sessionStateWord(heidi);
  assert.equal(word, "Working");
  const row = screenRowLabel({
    sessionWord: word,
    stalled: true,
    cached: false,
    connected: true,
    verb: "tap",
    typing: null,
  });
  assert.equal(row, "Working · screen reconnecting…");
  assert.ok(!/not responding/.test(row), "a late screen does not contradict the session's state");
  assert.equal(
    screenRowLabel({
      sessionWord: null,
      stalled: true,
      cached: false,
      connected: true,
      verb: "tap",
      typing: null,
    }),
    "not responding",
    "said only when nothing knows better",
  );
  assert.equal(
    screenRowLabel({
      sessionWord: "Needs you",
      stalled: false,
      cached: false,
      connected: true,
      verb: "tap",
      typing: null,
    }),
    "Needs you · live",
  );
  assert.equal(
    screenRowLabel({
      sessionWord: null,
      stalled: false,
      cached: true,
      connected: false,
      verb: "tap",
      typing: null,
    }),
    "last screen · updating…",
  );
}

console.log("✓ session-primary-action: state, word and button agree in every view");
