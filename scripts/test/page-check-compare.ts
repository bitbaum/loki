/**
 * The deploy rolls a change back when it made the live page worse on a phone.
 * These pin what "worse" means — only things this change ADDED, never a
 * problem the page already had — and that no baseline is never a regression.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  comparePageChecks,
  isOutsideImage,
  shorterOnPurpose,
} from "../hetzner/page-check-compare.mjs";

const good = {
  ok: true,
  status: 200,
  overflowX: false,
  errors: 0,
  brokenImages: 0,
  textLength: 1000,
  headings: 8,
};
const worse = (patch: Partial<typeof good>) => comparePageChecks(good, { ...good, ...patch });

assert.deepEqual(comparePageChecks(good, good).regressions, [], "unchanged is fine");
assert.deepEqual(worse({ textLength: 1200, headings: 9 }).regressions, [], "more content is fine");

assert.match(worse({ ok: false, status: 500 }).regressions[0]!, /no longer loads \(HTTP 500\)/);
assert.match(worse({ overflowX: true }).regressions[0]!, /scrolls sideways/);
assert.match(worse({ errors: 2 }).regressions[0]!, /new script errors in the browser \(0 → 2\)/);
assert.match(worse({ brokenImages: 1 }).regressions[0]!, /images broke/);

// Another site's images are not the deploy's: biaslens#293 was rolled back for two
// news thumbnails the news site refused to the box (2026-12-18).
{
  const page = "https://biaslens.orangecat.ch/en/story/1";
  assert.equal(isOutsideImage("/logo.svg", page), false, "own file");
  assert.equal(isOutsideImage("https://biaslens.orangecat.ch/a.png", page), false, "own origin");
  assert.equal(
    isOutsideImage("/_next/image?url=%2Fhero.jpg&w=640", page),
    false,
    "own optimised file",
  );
  assert.equal(isOutsideImage("data:image/png;base64,AAAA", page), false, "inline");
  assert.equal(isOutsideImage("https://thehill.com/x.jpg", page), true, "another origin");
  assert.equal(
    isOutsideImage("/api/preview-image?u=https%3A%2F%2Fthehill.com%2Fx.jpg", page),
    true,
    "the site's proxy of another site",
  );
  assert.equal(isOutsideImage("/_next/image?url=https%3A%2F%2Fcdn.x.com%2Fa.jpg", page), true);

  const { regressions, notes } = comparePageChecks(
    { ...good, outsideBrokenImages: 2 },
    { ...good, outsideBrokenImages: 2 },
  );
  assert.deepEqual(regressions, [], "outside images never roll back");
  assert.ok(
    notes.some((n) => /2 image\(s\) from other sites/.test(n)),
    "but they are reported",
  );

  const named = comparePageChecks(
    { ...good, brokenImages: 1, brokenImageSrcs: ["https://x/old.png"] },
    { ...good, brokenImages: 2, brokenImageSrcs: ["https://x/old.png", "https://x/new.png"] },
  );
  assert.match(named.regressions[0]!, /images broke \(1 → 2/);
  assert.deepEqual(named.notes, ["broken image: https://x/new.png"], "only the new one is named");
}

// The new errors are named, not just counted; ones the page already had are not repeated.
{
  const before = { ...good, errors: 1, errorTexts: ["old: widget"] };
  const after = {
    ...good,
    errors: 3,
    errorTexts: ["old: widget", "Failed to load resource: 404 (https://x/a.js)", "uncaught: boom"],
  };
  const { regressions, notes } = comparePageChecks(before, after);
  assert.match(regressions[0]!, /\(1 → 3\)/);
  assert.deepEqual(notes, [
    "browser error: Failed to load resource: 404 (https://x/a.js)",
    "browser error: uncaught: boom",
  ]);
  assert.deepEqual(
    worse({ errors: 1 }).notes,
    [],
    "a reading without texts (an older page-check) still compares",
  );
}
assert.match(worse({ textLength: 400 }).regressions[0]!, /text disappeared/);
assert.match(worse({ headings: 0 }).regressions.join(" "), /every heading disappeared/);
assert.deepEqual(worse({ textLength: 600 }).regressions, [], "a 40% edit is an edit, not a wipe");

// A redesign is not a wipe: heidi#573 made the phone home page two screens instead of
// eleven on purpose and was rolled back for it (2026-12-23). A product may say so, until a date.
{
  const on = { shorterOnPurpose: true };
  const shorter = comparePageChecks(good, { ...good, textLength: 300 }, on);
  assert.deepEqual(shorter.regressions, [], "declared shorter is not rolled back");
  assert.match(shorter.notes.join(" "), /declared on purpose/, "but it is said");
  assert.match(
    comparePageChecks(good, { ...good, textLength: 300 }).regressions[0]!,
    /text disappeared/,
    "undeclared, it still is",
  );
  assert.match(
    comparePageChecks(good, { ...good, textLength: 120 }, on).regressions[0]!,
    /text disappeared/,
    "an empty page is never on purpose",
  );
  assert.match(
    comparePageChecks(good, { ...good, textLength: 300, headings: 0 }, on).regressions.join(" "),
    /text disappeared.*every heading|every heading/,
    "nor a page without headings",
  );
  for (const patch of [
    { overflowX: true },
    { errors: 1 },
    { brokenImages: 1 },
    { ok: false, status: 500 },
  ])
    assert.equal(
      comparePageChecks(good, { ...good, textLength: 300, ...patch }, on).regressions.length,
      1,
      "every other rule still rolls back",
    );

  const now = new Date("2026-12-24T10:00:00Z");
  assert.equal(shorterOnPurpose("2026-12-24", now).accepted, true, "the day itself");
  assert.equal(shorterOnPurpose("2026-12-30", now).accepted, true, "a few days ahead");
  assert.equal(shorterOnPurpose("2026-12-23", now).accepted, false, "it ends by itself");
  assert.equal(shorterOnPurpose("2027-06-01", now).accepted, false, "never a standing switch-off");
  assert.equal(shorterOnPurpose("soon", now).accepted, false);
  assert.deepEqual(
    shorterOnPurpose("", now),
    { accepted: false },
    "nothing declared, nothing said",
  );
  assert.deepEqual(shorterOnPurpose(undefined, now), { accepted: false });
}

// A client preview behind an access code: going behind the gate (or out from
// behind it) is not "the text disappeared"; gated on both sides is compared.
const gate = { ...good, textLength: 180, headings: 0, gated: true };
assert.deepEqual(
  comparePageChecks(good, gate).regressions,
  [],
  "going behind a gate is no regression",
);
assert.match(comparePageChecks(good, gate).notes.join(" "), /behind an access code/);
assert.deepEqual(
  comparePageChecks(gate, good).regressions,
  [],
  "coming out from a gate has no baseline",
);
assert.match(
  comparePageChecks(gate, { ...gate, overflowX: true }).regressions[0]!,
  /scrolls sideways/,
  "a gated page is still compared with the gated page before it",
);
assert.match(
  comparePageChecks(good, { ...gate, ok: false, status: 500 }).regressions[0]!,
  /no longer loads/,
  "a gate does not excuse a page that does not load",
);

// Only what the change added: a page that already had the problem is not worse.
const already = { ...good, overflowX: true, errors: 3, brokenImages: 1 };
assert.deepEqual(comparePageChecks(already, already).regressions, []);
assert.deepEqual(
  comparePageChecks(already, { ...already, errors: 2 }).regressions,
  [],
  "fewer errors",
);

// No baseline — first deploy, or the old page was down — is reported, not failed.
for (const before of [null, { ...good, ok: false, status: 502 }]) {
  const v = comparePageChecks(before, { ...good, overflowX: true });
  assert.deepEqual(v.regressions, [], "nothing to compare is never a rollback");
  assert.ok(v.notes.some((n) => /no earlier version/.test(n)));
  assert.ok(
    v.notes.some((n) => /scrolls sideways/.test(n)),
    "still says what it saw",
  );
}

// The shared deploy looks before AND after, and rolls back only on "worse".
const wf = readFileSync(".github/workflows/selfhost-deploy.yml", "utf8");
const before = wf.indexOf("Look at the live page before the deploy");
const deploy = wf.indexOf("- name: Deploy\n");
const after = wf.indexOf("Compare the live page with before");
assert.ok(
  before > 0 && before < deploy && deploy < after,
  "before → deploy → after, in that order",
);
assert.match(wf, /if \[ "\$rc" -eq 2 \]; then[\s\S]*rollback\.sh/, "worse → roll back");
assert.match(
  wf,
  /ACCEPT_SHORTER_PAGE_UNTIL: \$\{\{ inputs\.accept-shorter-page-until \}\}/,
  "the declared date reaches the compare",
);

// Text in the workflow is not behaviour: the line above held while `bash -e`
// ended the step at the compare's exit 2 and nothing was rolled back. Run the
// step itself, the way the runner does, with stand-ins around it.
const script = wf
  .slice(after)
  .split("        run: |\n")[1]!
  .split("      - name:")[0]!
  .replace(/^ {10}/gm, "")
  .replace("${{ inputs.app }}", "demo");
const tmp = mkdtempSync(path.join(tmpdir(), "page-check-"));
try {
  const dir = path.join(tmp, "page-check");
  mkdirSync(path.join(dir, "node_modules/playwright"), { recursive: true });
  writeFileSync(path.join(dir, "page-check.mjs"), "");
  writeFileSync(
    path.join(dir, "page-check-compare.mjs"),
    'console.log("WORSE: stand-in"); process.exit(2);',
  );
  writeFileSync(path.join(tmp, "rollback.sh"), `touch "${tmp}/rolled-back"`);
  assert.throws(() =>
    execFileSync("bash", ["-e", "-c", script], {
      env: { ...process.env, RUNNER_TEMP: tmp, TOOLING: tmp, DOMAIN: "demo.example" },
      stdio: "pipe",
    }),
  );
  assert.ok(existsSync(path.join(tmp, "rolled-back")), "a worse page is actually rolled back");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log("page-check-compare: ok");
