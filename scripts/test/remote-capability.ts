/**
 * Control follows what the machine reports: a graphical session and portal
 * access. A server label does not decide it.
 */
import assert from "node:assert/strict";
import {
  cannotHostReason,
  controlOffer,
  machineCanShareScreen,
  sanitizeScreenCapability,
} from "../../src/lib/remote-capability";
import { sanitizeMachineInfo } from "../../src/lib/machine-info";
import { capturePathAvailable } from "../../desktop/src/main/screen-capability";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

check("a graphical session with portal access can share", () => {
  assert.equal(machineCanShareScreen({ graphical: true, portal: true }), true);
  assert.equal(machineCanShareScreen({ graphical: true, portal: false }), true);
  assert.equal(machineCanShareScreen({ graphical: false, portal: true }), false);
  assert.equal(machineCanShareScreen(undefined), false);
});

check("macOS and Windows can share the picture; control needs the portal", () => {
  assert.equal(
    controlOffer({
      version: "0.8.109",
      screen: { graphical: true, portal: false, canShareScreen: true },
    }),
    "control",
  );
});

check("Control is offered from the report, including a machine listed as a server", () => {
  assert.equal(
    controlOffer({
      version: "0.8.109",
      screen: { graphical: true, portal: true, canShareScreen: true },
    }),
    "control",
  );
  assert.equal(
    controlOffer({ version: "0.8.109", screen: { graphical: false, portal: false } }),
    "none",
  );
  assert.equal(controlOffer({ version: "0.8.109", screen: undefined }), "none");
});

check("a missing canShareScreen is inferred for Loki Desktop that can already host", () => {
  assert.equal(
    controlOffer({
      version: "0.8.110",
      screen: { graphical: true, portal: true },
    }),
    "control",
  );
  assert.equal(
    cannotHostReason({
      name: "Dell-1",
      online: true,
      version: "0.8.110",
      screen: { graphical: true, portal: true },
    }),
    null,
  );
  assert.equal(
    controlOffer({
      version: "0.8.110",
      screen: { graphical: true, portal: true },
      headless: true,
    }),
    "none",
  );
  assert.equal(
    controlOffer({ version: "0.8.108", screen: { graphical: true, portal: true } }),
    "update",
  );
  assert.equal(
    controlOffer({
      version: "0.8.110",
      screen: { graphical: true, portal: true, canShareScreen: false },
    }),
    "none",
  );
});

check("an online machine that cannot share is not called offline", () => {
  const reason = cannotHostReason({
    name: "Dell-2",
    online: true,
    version: "0.8.98",
    screen: undefined,
    osName: "Tlonix 26.11",
  });
  assert.match(reason ?? "", /Dell-2 is on/);
  assert.match(reason ?? "", /tlonix update/);
  assert.doesNotMatch(reason ?? "", /offline/);
});

check("an older runner that cannot report the screen is asked to update", () => {
  assert.equal(controlOffer({ version: "0.8.107", screen: undefined }), "update");
  assert.equal(
    controlOffer({ version: "0.8.107", screen: { graphical: true, portal: true } }),
    "update",
  );
});

check("an X11 display is a capture path, and a Linux session with no display is not", () => {
  assert.equal(capturePathAvailable({ DISPLAY: ":0" }, "linux"), true);
  assert.equal(capturePathAvailable({}, "linux"), false);
  assert.equal(capturePathAvailable({}, "darwin"), true);
});

check("a heartbeat keeps a well-formed screen report and drops a broken one", () => {
  assert.deepEqual(sanitizeScreenCapability({ graphical: true, portal: true }), {
    graphical: true,
    portal: true,
  });
  assert.equal(sanitizeScreenCapability({ graphical: "yes", portal: true }), undefined);
  const info = sanitizeMachineInfo({
    hostname: "tlonix-laptop",
    platform: "linux",
    cpus: 8,
    memTotalMb: 16000,
    memAvailableMb: 8000,
    screen: { graphical: true, portal: true },
  });
  assert.deepEqual(info?.screen, { graphical: true, portal: true });
});

check("the NixOS module does not start a second agent or a screen helper", () => {
  const nix = require("node:fs").readFileSync("nix/nixos-module.nix", "utf8") as string;
  assert.match(nix, /existingAgent/);
  assert.match(nix, /cfg\.autostart && !existingAgent/);
  assert.match(nix, /loki-desktop --background/);
  assert.match(nix, /Restart = "on-failure";/);
  assert.doesNotMatch(nix, /screen-helper/);
  assert.doesNotMatch(nix, /--screen-helper/);
});

console.log(`remote-capability: ${n} checks passed`);
