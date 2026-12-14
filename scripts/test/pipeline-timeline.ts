// The pipeline timeline (scripts/ci/pipeline-timeline.ts): stages are plain
// differences between recorded times, and a missing record is "n/a", never a guess.
import assert from "node:assert/strict";
import {
  GITHUB_PASSED,
  GITHUB_PENDING,
  LAPTOP_PASSED,
  LAPTOP_PENDING,
  human,
  stagesFrom,
  totals,
  type Facts,
} from "../ci/pipeline-timeline";

// The timestamps GitHub recorded for pull request #1808 (14 Dec 2026), read with
// `pipeline-timeline.ts 1808 --json`; the live time is when the live site was
// first seen on the new build.
const f: Facts = {
  prCreatedAt: "2026-12-14T17:06:07Z",
  mergedAt: "2026-12-14T17:25:36Z",
  checkStartedAt: "2026-12-14T17:06:35Z",
  checkPassedAt: "2026-12-14T17:21:27Z",
  laptopVerifyStartedAt: "2026-12-14T17:06:25Z",
  laptopVerifyEndedAt: "2026-12-14T17:29:20Z",
  mainCiStartedAt: "2026-12-14T17:25:40Z",
  mainCiEndedAt: "2026-12-14T17:30:22Z",
  buildStartedAt: "2026-12-14T17:30:26Z",
  buildEndedAt: "2026-12-14T17:33:39Z",
  releaseAt: "2026-12-14T17:33:26Z",
  liveAt: "2026-12-14T17:36:37Z",
};
const byName = Object.fromEntries(stagesFrom(f).map((s) => [s.name, s.seconds]));
assert.deepEqual(byName, {
  check: 892, // 14 min 52 s
  "laptop verify": 1375, // 22 min 55 s, beside the check, wasted
  "merge wait": 249,
  "main CI": 282,
  build: 193,
  "to live": 191,
});
assert.deepEqual(totals(f), { openedToMerged: 1169, mergedToLive: 661 });

// The two writers of forge/verify are told apart by their words.
assert.match("GitHub is checking merge 48fe34e051fd", GITHUB_PENDING);
assert.match("GitHub check passed on merge 48fe34e051fd", GITHUB_PASSED);
assert.match("verifying merge 48fe34e051fd on g-latitudee7470", LAPTOP_PENDING);
assert.match("verify passed on merge 48fe34e051fd", LAPTOP_PASSED);
assert.doesNotMatch("verify passed on merge 48fe34e051fd", GITHUB_PASSED);
assert.doesNotMatch("GitHub check passed on merge 48fe34e051fd", LAPTOP_PASSED);

// A missing record is n/a, not a number made up from the others.
const partial = stagesFrom({ ...f, liveAt: null, buildEndedAt: null });
assert.equal(partial.find((s) => s.name === "to live")!.seconds, null);
assert.equal(partial.find((s) => s.name === "build")!.seconds, null);
assert.equal(partial.find((s) => s.name === "check")!.seconds, 892, "the others still read");
// A run that ended before it started is a bad record: n/a, not a negative time.
assert.equal(
  stagesFrom({ ...f, checkPassedAt: "2026-12-14T17:00:00Z" }).find((s) => s.name === "check")!
    .seconds,
  null,
);

assert.equal(human(47), "47 s");
assert.equal(human(120), "2 min");
assert.equal(human(892), "14 min 52 s");
assert.equal(human(null), "n/a");

console.log("pipeline-timeline: ok");
