// Install help (lib/install-help, redesign PRD R6): the steps for the device
// in hand, and nothing to do when Loki is already installed.
import assert from "node:assert/strict";
import { installDeviceOf, installHelpFor } from "../../src/lib/install-help";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const LINUX =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

assert.equal(installDeviceOf(IPHONE), "iphone");
assert.equal(installDeviceOf(ANDROID), "android");
assert.equal(installDeviceOf(LINUX), "computer");

const iphone = installHelpFor({ device: "iphone", standalone: false });
assert.equal(iphone.installed, false);
assert.match(iphone.steps.join(" "), /Share/);
assert.match(iphone.steps.join(" "), /Add to Home Screen/);
// The one thing nobody guesses: notifications need the installed app.
assert.match(iphone.note ?? "", /notifications only work from the icon/);

const android = installHelpFor({ device: "android", standalone: false });
assert.match(android.steps.join(" "), /Add to Home screen|Install app/);

const computer = installHelpFor({ device: "computer", standalone: false });
assert.match(computer.note ?? "", /Loki Desktop/);

for (const device of ["iphone", "android", "computer"] as const) {
  const done = installHelpFor({ device, standalone: true });
  assert.equal(done.installed, true);
  assert.deepEqual(done.steps, [], "installed: nothing left to do");
  for (const text of [done.title, ...installHelpFor({ device, standalone: false }).steps]) {
    assert.doesNotMatch(text, /PWA|service worker|manifest/i, "no inside words");
  }
}
console.log("install-help: ok");
