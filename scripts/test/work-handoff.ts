import assert from "node:assert/strict";
import { workNote, workRow } from "../../src/lib/work-handoff";
const note = {
  id: "d7212243-c39f-45ce-a16f-f00eadbe222a",
  speaker: "Astra",
  target: "Fable",
  project: "loki",
  kind: "assignment",
  item: "R5.2",
  text: "Check the deployment evidence.",
  model: "Carbon",
};
const parsed = workNote.parse(note);
assert.equal(workRow("a", parsed, "today").msgId, workRow("a", parsed, "tomorrow").msgId);
assert.equal(workRow("b", parsed, "today").userId, "b");
for (const change of [
  { text: "" },
  { item: undefined },
  { kind: "live" },
  { text: "private" },
  { text: "off the record" },
  { speaker: "password=secret" },
  { text: "ck_" + "x".repeat(25) },
  { text: "a".repeat(12001) },
  { transcript: "never upload" },
  { userId: "other" },
]) {
  assert.equal(workNote.safeParse({ ...note, ...change }).success, false);
}
assert.equal(workNote.safeParse({ ...note, item: undefined, kind: "review" }).success, true);
