// Dragging the launcher: snap to the nearest side edge at the dropped height,
// remembered per site. Pure half — the browser half is in
// widget-host-avoid-browser.ts ("drag").
// Run: npx tsx scripts/test/widget-drag.ts
import assert from "node:assert/strict";
import { dragRange, dragTop, snapToEdge, SNAP_MARGIN } from "../../widget/visitor-placement";

const vp = { width: 400, height: 800 };
const at = (left: number, top: number) => ({ left, top, width: 44, height: 44 });

assert.equal(snapToEdge(at(10, 300), vp).side, "left", "dropped left of centre → left edge");
assert.equal(snapToEdge(at(300, 300), vp).side, "right", "dropped right of centre → right edge");
assert.equal(snapToEdge(at(0, 0), vp).y, 0, "top clamps to 0");
assert.equal(snapToEdge(at(0, 2000), vp).y, 1, "below the fold clamps to 1");
const mid = snapToEdge(at(300, 378), vp);
assert.ok(Math.abs(mid.y - 0.5) < 0.01, "middle drop is y≈0.5");
// Round trip: the height you let go at is the height it stays at.
assert.equal(dragTop(mid, 44, 800), 378);
assert.equal(dragTop({ side: "left", y: 0 }, 44, 800), SNAP_MARGIN);
assert.equal(dragTop({ side: "left", y: 1 }, 44, 800), 800 - 44 - SNAP_MARGIN);
// A fraction survives a smaller viewport and stays on screen.
assert.ok(dragTop({ side: "right", y: 1 }, 44, 500) + 44 <= 500);

// Clear of the page's tab bar and the device's safe areas, at both phone and
// desktop sizes: the band's bottom stops above the bar, its top below the notch.
for (const [w, h, bar] of [
  [390, 844, { top: 844 - 64, bottom: 844 }],
  [1280, 800, { top: 800 - 56, bottom: 800 }],
] as const) {
  const r = dragRange(h, 44, [bar], { top: 47, bottom: 34 });
  assert.ok(r.maxTop + 44 <= bar.top - SNAP_MARGIN + 0.5, `${w}x${h}: button ends above the bar`);
  assert.ok(r.minTop >= 47 + SNAP_MARGIN, `${w}x${h}: button starts below the notch`);
  const low = snapToEdge(
    { left: w - 60, top: h - 50, width: 44, height: 44 },
    { width: w, height: h },
    r,
  );
  assert.equal(low.y, 1, "dropped on the bar → pinned to the lowest clear spot");
  assert.equal(dragTop(low, 44, h, r), r.maxTop);
  assert.ok(dragTop(low, 44, h, r) + 44 <= bar.top, "never on the bar");
}
// A bar at the top lifts the band's start; a tiny screen gives one position.
assert.equal(dragRange(800, 44, [{ top: 0, bottom: 56 }]).minTop, 56 + SNAP_MARGIN);
const tiny = dragRange(100, 44, [{ top: 60, bottom: 100 }]);
assert.ok(tiny.maxTop >= tiny.minTop, "total: never a negative room");
console.log("✓ drag snaps to the nearest edge and keeps its height");
