/**
 * What stands between a question and the first word of its answer.
 * Run: npx tsx scripts/test/chat-answer-path.ts
 */
import assert from "node:assert/strict";
import { readWithin } from "@/lib/awareness/read-within";
import { isTimeZone } from "@/lib/agent/now-line";
import { inViewerZone } from "@/lib/agent/viewer-zone";
import { clockLabel, timeLabel } from "@/lib/agent/when-labels";
import { isPlainQuestion, resolveCommand } from "@/lib/command-resolve";

// Plainly a question: answered at once, with no model asked where it goes and
// no search for something to draft.
for (const t of [
  "What is running right now, and what should I look at first? Answer in two sentences.",
  "What's left on loki?",
  "How much quota is left",
  "Tell me what happened last night. Keep it short.",
]) {
  assert.ok(isPlainQuestion(t), `question: ${t}`);
}
// Anything that may ask for work or a draft still goes the careful way.
for (const t of [
  "Could you run the tests on loki?",
  "What is the status? Then run the tests on loki.",
  "What's next, and fix the first one",
  "Remind me to call the dentist on Monday",
  "ok",
  "",
]) {
  assert.ok(!isPlainQuestion(t), `not plainly a question: ${t}`);
}

async function main() {
  const r = await resolveCommand({ text: "What is running on loki now?", projects: ["loki", "b"] });
  assert.equal(r.kind, "chat");
  assert.equal(r.projectKey, "loki");
  assert.equal(r.reason, "plain question", "decided without a model");

  // Times are on the asker's clock, also in two answers at the same moment.
  const at = "2026-12-24T03:20:00Z";
  const later = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return timeLabel(at);
  };
  assert.deepEqual(
    await Promise.all([inViewerZone("Europe/Zurich", later), inViewerZone("Asia/Tokyo", later)]),
    ["24 Dec 2026 04:20", "24 Dec 2026 12:20"],
  );
  assert.equal(await inViewerZone("Asia/Tokyo", async () => clockLabel(Date.parse(at))), "12:20");
  assert.ok(isTimeZone("Europe/Zurich") && !isTimeZone("Mars/Olympus") && !isTimeZone(undefined));

  // A slow reading is not waited for; it is there for the next question.
  let reads = 0;
  let finish: (v: string) => void = () => {};
  const slow = () => {
    reads++;
    return new Promise<string>((resolve) => (finish = resolve));
  };
  assert.equal(await readWithin("k", 5, slow), null, "nothing known yet");
  assert.equal(await readWithin("k", 5, slow), null);
  assert.equal(reads, 1, "a second question joins the reading under way");
  finish("first");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await readWithin("k", 5, slow), "first", "too slow again: the last known");
  finish("second");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await readWithin("k", 50, async () => "third"), "third", "in time: the fresh one");
  assert.equal(
    await readWithin("k", 50, () => Promise.reject(new Error("down"))),
    "third",
    "a failed reading keeps the last known",
  );
  console.log("chat-answer-path: ok");
}
void main();
