// The landing's picture plays one story, in an order that is true
// (lib/hero-story).
import assert from "node:assert/strict";
import {
  HERO_ASKED,
  HERO_FRAMES,
  HERO_LAST,
  HERO_SAID,
  HERO_STEPS,
  nextHeroFrame,
} from "../../src/lib/hero-story";

const said = HERO_SAID.split(" ").length;
const asked = HERO_ASKED.split(" ").length;

HERO_FRAMES.forEach((frame, i) => {
  const before = HERO_FRAMES[i - 1];
  if (before) {
    // Nothing that is there goes away again before the story ends.
    assert.ok(frame.said >= before.said && frame.steps >= before.steps, `frame ${i}`);
    assert.ok(frame.asked >= before.asked, `frame ${i}`);
    assert.ok(frame.steps - before.steps <= 1, `frame ${i} ticks one step at a time`);
  }
  // Nothing is built before the whole sentence is said, nothing is changed
  // before the whole change is asked for, and none is asked before it is online.
  if (frame.steps > 0) assert.equal(frame.said, said);
  if (frame.asked > 0) assert.equal(frame.steps, HERO_STEPS.length);
  if (frame.change !== "none") assert.equal(frame.asked, asked);
  assert.ok(frame.ms > 0 && frame.now.length > 0);
});

// The last frame is the finished picture, and the story starts again after it.
const last = HERO_FRAMES[HERO_LAST]!;
assert.deepEqual([last.said, last.steps, last.asked, last.change], [said, 4, asked, "done"]);
assert.equal(nextHeroFrame(HERO_LAST), 0);
assert.equal(nextHeroFrame(0), 1);
// Short enough to be watched on a phone before scrolling on.
const total = HERO_FRAMES.reduce((sum, frame) => sum + frame.ms, 0);
assert.ok(total > 10_000 && total < 22_000, `the story takes ${total} ms`);
console.log("hero-story: ok");
