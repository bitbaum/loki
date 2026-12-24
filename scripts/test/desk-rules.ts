/**
 * A session follows the person from device to device (R25, R27), and unsent
 * words are never lost on the way.
 * Run: npx tsx scripts/test/desk-rules.ts
 */
import assert from "node:assert/strict";
import {
  WINDOW_GONE_MS,
  alsoOpenOn,
  continueOffer,
  deskDevices,
  deviceFrom,
  draftStep,
  showingHref,
  type DeskShowing,
  type DeskWindow,
} from "../../src/lib/desk/rules";

const now = Date.parse("2026-12-24T08:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const show = (tab: string): DeskShowing => ({ tab, source: "cloud", view: "chat", title: tab });
const win = (
  showing: DeskShowing | null,
  since: number,
  seen: number,
  visible = true,
): DeskWindow => ({ showing, since: ago(since), seenAt: ago(seen), visible, screen: null });
const row = (deviceId: string, windows: Record<string, DeskWindow>, seen = 1_000) => ({
  deviceId,
  kind: "computer",
  label: deviceId,
  name: null,
  windows,
  lastSeenAt: new Date(now - seen),
});

// Which devices are open, away and off; this one first.
const devices = deskDevices(
  [
    row("off", { a: win(show("loki"), 9e6, WINDOW_GONE_MS + 1) }, 9e5),
    row("away", { a: win(show("heidi"), 60_000, 40_000, false) }),
    row("open", { a: win(show("evig"), 30_000, 2_000) }),
    row("me", { w: win(null, 5_000, 0) }),
  ],
  "me",
  now,
);
assert.deepEqual(
  devices.map((d) => [d.id, d.state, d.windows.length]),
  [
    ["me", "open", 1],
    ["open", "open", 1],
    ["away", "away", 1],
    ["off", "off", 0],
  ],
);

// Continue offers what another device opened last.
assert.equal(continueOffer(devices, "w", now)?.showing.tab, "evig");
const mine = (tab: string, since: number) =>
  deskDevices(
    [
      row("open", { a: win(show("evig"), 30_000, 2_000) }),
      row("me", { w: win(show(tab), since, 0) }),
    ],
    "me",
    now,
  );
assert.equal(continueOffer(mine("EVIG", 60_000), "w", now), null, "it is open here already");
assert.equal(continueOffer(mine("loki", 10_000), "w", now), null, "this one was opened later");
assert.equal(continueOffer(mine("loki", 60_000), "w", now)?.device.id, "open");
assert.deepEqual(
  alsoOpenOn(devices, { tab: "Evig", source: "cloud" }).map((d) => d.id),
  ["open"],
);
assert.deepEqual(alsoOpenOn(devices, { tab: "evig", source: "machine" }), []);
assert.equal(showingHref(show("a b")), "/terminal?tab=a+b&source=cloud&view=chat");

// Unsent words.
const none = { do: "nothing" };
assert.deepEqual(draftStep("", null, null), none);
assert.deepEqual(draftStep("fix", null, null), { do: "send" });
assert.deepEqual(draftStep("", null, { text: "fix it", rev: 1 }), { do: "show", text: "fix it" });
assert.deepEqual(draftStep("fix it", { text: "fix it", rev: 1 }, { text: "fix it", rev: 1 }), none);
assert.deepEqual(
  draftStep("fix it", { text: "fix it", rev: 1 }, { text: "", rev: 2 }),
  { do: "show", text: "" },
  "sent on the other device: the box here empties too",
);
assert.deepEqual(
  draftStep("fix it now", { text: "fix it", rev: 1 }, { text: "", rev: 2 }),
  { do: "show", text: "fix it now" },
  "words typed here since are kept",
);
assert.deepEqual(
  draftStep("mine", { text: "", rev: 1 }, { text: "theirs", rev: 2 }),
  { do: "show", text: "theirs\nmine" },
  "both wrote at once: both stay",
);
assert.deepEqual(draftStep("", { text: "fix it", rev: 3 }, { text: "fix it", rev: 3 }), {
  do: "send",
});

// What a browser calls itself.
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/18 Safari/605";
assert.deepEqual(deviceFrom(mac), { kind: "computer", label: "Safari on Mac" });
assert.deepEqual(deviceFrom(mac, { touchPoints: 5 }), { kind: "tablet", label: "iPad" });
assert.equal(
  deviceFrom("Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537").kind,
  "phone",
);
assert.equal(
  deviceFrom("Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537", { desktopApp: true }).label,
  "Loki Desktop on Linux",
);
console.log("✓ desk-rules");
