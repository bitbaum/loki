// Where the feedback tab sits: one home, moved only by the person, the page's
// own marks and the operator's side, and never into a bottom corner. The pure
// half; widget-tab-browser.ts and widget-host-avoid-browser.ts are the real one.
// Run: npx tsx scripts/test/widget-placement.ts
import {
  BOTTOM_CLEAR,
  centredTop,
  clearTop,
  EDGE_GAP,
  fractionFor,
  nudgeTop,
  overlaps,
  resolvePlaceDirective,
  sideOf,
  tabBand,
  TAB_HEIGHT,
  topFor,
  toRect,
  type Rect,
} from "../../widget/placement";
import {
  normalizeWidgetPlacement,
  placementForSide,
  WIDGET_CORNERS,
  widgetSide,
} from "../../src/config/widget-placement";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

const rect = (left: number, top: number, w: number, h: number): Rect => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

// ---- overlaps ----
ok(overlaps(rect(0, 0, 10, 10), rect(5, 5, 10, 10)), "overlapping rects overlap");
ok(!overlaps(rect(0, 0, 10, 10), rect(20, 20, 5, 5)), "distant rects do not");
ok(
  !overlaps(rect(0, 0, 10, 10), rect(10, 0, 10, 10)),
  "touching edges do NOT count — a launcher flush beside another is fine",
);

// ---- DOMRect shape: the bug every other assertion here missed ----
//
// An older function here cloned its input with `{...own}`. At runtime `own` is a
// DOMRect from getBoundingClientRect(), whose left/top/right/bottom are GETTERS
// ON THE PROTOTYPE — not own enumerable properties. The spread produced `{}`,
// every comparison became `undefined < number` (false), and the function
// silently concluded nothing was ever in the way. It did nothing in
// production while every assertion here stayed green, because their fixtures
// are object literals and those spread perfectly.
//
// This fixture reproduces the real shape. It must behave identically to a plain
// object, so a future refactor cannot reintroduce a spread.
// Built with prototype getters and NO own properties, which is precisely what
// makes a real DOMRect spread to `{}`. A class with fields would not reproduce
// it — TypeScript turns those into own properties and the spread survives.
function fakeDOMRect(l: number, t: number, w: number, h: number): Rect {
  const proto = {
    get left() {
      return l;
    },
    get top() {
      return t;
    },
    get right() {
      return l + w;
    },
    get bottom() {
      return t + h;
    },
  };
  return Object.create(proto) as Rect;
}
const own = rect(1376, 836, 48, 48);
const chat = rect(1360, 820, 60, 60);
const ownDom = fakeDOMRect(1376, 836, 48, 48);
const chatDom = fakeDOMRect(1360, 820, 60, 60);

ok(
  Object.keys({ ...(ownDom as object) }).length === 0,
  "fixture is faithful: spreading it yields NO own properties, exactly like a real DOMRect",
);
ok(
  overlaps(toRect(ownDom), toRect(chatDom)) === overlaps(own, chat),
  "a getter-backed rect measures the SAME as a plain object — the prod bug",
);
ok(
  toRect(ownDom).bottom === own.bottom && toRect(ownDom).left === own.left,
  "toRect reads through prototype getters",
);
ok(probeCornerOverlapCheck(ownDom, chatDom), "overlaps() works on getter-backed rects too");
function probeCornerOverlapCheck(a: Rect, b: Rect): boolean {
  return overlaps(toRect(a), toRect(b));
}

// ---- the band: never a bottom corner, never under a notch ----
for (const [name, height, insets] of [
  ["phone", 844, { top: 47, bottom: 34 }],
  ["desktop", 900, { top: 0, bottom: 0 }],
  ["phone on its side", 390, { top: 0, bottom: 21 }],
] as const) {
  const band = tabBand(height, insets);
  ok(band.min >= insets.top + EDGE_GAP, `${name}: starts below the notch`);
  ok(
    band.max + TAB_HEIGHT <= height - BOTTOM_CLEAR - insets.bottom,
    `${name}: ends above the bottom corner and the home indicator`,
  );
  const home = centredTop(height, band);
  ok(home >= band.min && home <= band.max, `${name}: its home is inside the band`);
  for (const y of [-1, 0, 0.3, 1, 7]) {
    const top = topFor(y, band);
    ok(top >= band.min && top <= band.max, `${name}: a saved height of ${y} is inside the band`);
  }
  ok(
    [band.min, home, band.max].every((top) => topFor(fractionFor(top, band), band) === top),
    `${name}: the height you let go at is the height it stays at`,
  );
}
ok(centredTop(900, tabBand(900)) === (900 - TAB_HEIGHT) / 2, "its home is the middle of the edge");
{
  const tiny = tabBand(150);
  ok(tiny.max === tiny.min, "a screen too short for the band gives one position");
  ok(fractionFor(40, tiny) === 0, "and a height on it is still a number");
}

// ---- data-fc-avoid: stepped past, by the shortest way ----
{
  const band = tabBand(900);
  ok(clearTop(394, band) === 394, "nothing marked: it stays where it is wanted");
  ok(clearTop(394, band, [{ top: 836, bottom: 900 }]) === 394, "a bar elsewhere moves nothing");
  const up = clearTop(394, band, [{ top: 450, bottom: 700 }]);
  ok(up === 450 - EDGE_GAP - TAB_HEIGHT, "a marked stretch below its middle: just above it");
  const down = clearTop(394, band, [{ top: 200, bottom: 420 }]);
  ok(down === 420 + EDGE_GAP, "a marked stretch above its middle: just below it");
  const both = clearTop(394, band, [
    { top: 300, bottom: 420 },
    { top: 500, bottom: 640 },
  ]);
  ok(both === 640 + EDGE_GAP || both === 300 - EDGE_GAP - TAB_HEIGHT, "two of them: clear of both");
  ok(
    clearTop(660, band, [{ top: 600, bottom: 900 }]) <= 600 - EDGE_GAP - TAB_HEIGHT,
    "a bar at the bottom: above it, never under it",
  );
  ok(clearTop(394, band, [{ top: 0, bottom: 900 }]) === 394, "no room at all: shown, not missing");
}

// ---- arrow keys ----
{
  const band = tabBand(900);
  ok(nudgeTop(394, -1, 24, band) === 370, "up is up");
  ok(nudgeTop(394, 1, 24, band) === 418, "down is down");
  ok(nudgeTop(band.max, 1, 24, band) === band.max, "it stops at the end of the band");
  ok(nudgeTop(band.max - 5, 1, 24, band) === band.max, "and reaches it exactly");
  const wall = [{ top: 450, bottom: 500 }];
  const before = 450 - EDGE_GAP - TAB_HEIGHT;
  ok(nudgeTop(before, 1, 24, band, wall) === 500 + EDGE_GAP, "it goes past a marked stretch");
  ok(
    nudgeTop(before, 1, 24, band, [{ top: 450, bottom: 900 }]) === before,
    "with nothing clear beyond it, it stays",
  );
}

// ---- the operator's side: widget and server agree ----
// The widget cannot import from src/, so the reading exists twice. If they
// drift, the setting in Loki stops matching where the tab is.
for (const corner of WIDGET_CORNERS)
  ok(sideOf({ corner }) === widgetSide({ corner }), `both read the same side from "${corner}"`);
ok(sideOf({ corner: "top-left" }) === "left", "a left corner is the left edge");
for (const bad of [null, undefined, 7, "left", {}, { corner: "nope" }, { corner: 3 }])
  ok(sideOf(bad) === "right" && widgetSide(bad) === "right", `${JSON.stringify(bad)} is the right`);
for (const side of ["left", "right"] as const) {
  const stored = placementForSide(side);
  ok(sideOf(stored) === side, `choosing ${side} is served as ${side}`);
  ok(
    JSON.stringify(normalizeWidgetPlacement(stored)) === JSON.stringify(stored),
    `what is stored for ${side} is a placement the server accepts`,
  );
}
ok(normalizeWidgetPlacement({ offsetX: -50 }).offsetX === 0, "stored numbers stay bounded");
ok(normalizeWidgetPlacement({ offsetX: 99999 }).offsetX === 240, "at both ends");
ok(normalizeWidgetPlacement(null).corner === "bottom-right", "and a missing row is the default");

// ---- data-fc-place: the host contract ----
ok(resolvePlaceDirective([null, undefined]) === null, "no declaration, no directive");
ok(resolvePlaceDirective(["left"]) === "left", "an <html> declaration applies");
ok(resolvePlaceDirective(["left", "hidden"]) === "hidden", "a region overrides <html>");
ok(resolvePlaceDirective([" RIGHT "]) === "right", "values are trimmed and case-insensitive");
ok(
  resolvePlaceDirective(["hidden", "sideways"]) === "hidden",
  "an unknown value is ignored, not guessed",
);
ok(resolvePlaceDirective(["tab"]) === null, "tab is accepted and changes nothing");
ok(resolvePlaceDirective(["left", "tab"]) === "left", "a tab region keeps the site's side");
ok(resolvePlaceDirective(["hidden", "tab"]) === null, "a tab region still lifts a hidden site");
ok(
  resolvePlaceDirective([null, "hidden", "tab"]) === "hidden",
  "an open dialog keeps the launcher off it even when a later region asks for the tab",
);
ok(
  resolvePlaceDirective([null, "host", "tab"]) === "host",
  "a host-drawn launcher outranks the tab a later region asks for",
);
ok(
  resolvePlaceDirective([null, "host", "hidden"]) === "hidden",
  "an open dialog still keeps the launcher off it when the host draws its own",
);
ok(resolvePlaceDirective(["host"]) === "host", "host may be declared site-wide on <html>");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
