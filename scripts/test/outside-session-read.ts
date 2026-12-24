/**
 * A Claude conversation started outside Loki is read by its own id, never
 * another one of the same folder (R29).
 * Run: npx tsx scripts/test/outside-session-read.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSessionTranscript } from "../../desktop/src/main/session-transcript-read";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "outside-session-"));
async function main() {
  const [older, newer] = [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
  ];
  const folder = path.join(home, ".claude", "projects", "-work-shop");
  fs.mkdirSync(folder, { recursive: true });
  const line = (text: string) =>
    `${JSON.stringify({ type: "user", uuid: text, timestamp: "2026-12-24T08:00:00Z", message: { role: "user", content: text } })}\n`;
  fs.writeFileSync(path.join(folder, `${older}.jsonl`), line("the first one"));
  fs.writeFileSync(path.join(folder, `${newer}.jsonl`), line("the second one"));

  const read = (sessionId: string) =>
    readSessionTranscript({
      tab: "machine:local:claude:x",
      last: 20,
      provider: "claude",
      sessionId,
      home,
    });
  const found = await read(older);
  assert.equal(found.sessionId, older);
  assert.deepEqual(
    found.items.map((i) => i.text),
    ["the first one"],
  );
  assert.equal((await read("33333333-3333-4333-8333-333333333333")).items.length, 0);
  assert.equal((await read("../../../etc/passwd")).items.length, 0);
  console.log("✓ outside-session-read");
}
main()
  .finally(() => fs.rmSync(home, { recursive: true, force: true }))
  .then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
