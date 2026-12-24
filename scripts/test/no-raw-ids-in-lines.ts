// No list line shows a path, an id or the empty frame one left (lib/plain-words, R141).
import assert from "node:assert/strict";
import { plainText } from "../../src/lib/plain-words";

const says = (raw: string, plain: string) => assert.equal(plainText(raw), plain, raw);

says("Fixed the header in commit 1be367d.", "Fixed the header.");
says("Fixed the header (run 3f2a9c1e-1111-4222-8333-444455556666).", "Fixed the header.");
says("Tests pass: build 9c1e3f2a77", "Tests pass");
says("Read /home/someone/briefs/round-5.md and go on", "Read and go on");
says("The save button works (see https://example.com/a/b).", "The save button works.");
says("Changed src/components/Header.tsx to be smaller", "Changed to be smaller");
says("corner-shop~1a2b3c4d waits: Claude ran out", "corner-shop waits: Claude ran out");
says("The CRON_SECRET header was rejected", "A setting header was rejected");
says("Continue session_019MDtmXYZ", "Continue");
says("/home/someone/dev/site", "");

// Words that only look technical stay.
for (const same of [
  "Make the run button bigger.",
  "The build is green on the main branch.",
  "Retry, patch and/or plan again.",
  "The contact page (/contact) has the wrong hours.",
  "Opening hours are 9:00-17:00 from 2026-12-24",
  "center-com.ru has a new home page",
  "Read the whole session (both parts)",
]) {
  says(same, same);
}
for (const raw of [
  "See run abcdef12 in folder /opt/a/b (session session_1a2b3c), commit: 1be367d",
  "Root cause: x — commit: 1be367d",
]) {
  const line = plainText(raw);
  assert.doesNotMatch(line, /1be367d|\/opt|session_|abcdef12|\(\s*\)|\u0001/, line);
  assert.doesNotMatch(line, /\b(?:run|commit|folder|session):?\s*$/i, line);
}
console.log("no-raw-ids-in-lines: ok");
