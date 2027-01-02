/**
 * A computer that cannot send a picture says why in fixed words, and the
 * person watching gets the next step for that computer's system. A host's
 * own text never reaches the viewer's screen.
 * Run: npx tsx scripts/test/remote-capture.ts
 */
import assert from "node:assert/strict";
import {
  asCaptureDetail,
  asCaptureFamily,
  captureAdvice,
  captureDetailFromStatus,
  captureFamily,
  captureInstallCommand,
  missingPartsSteps,
  sanitizeCaptureParts,
} from "../../src/lib/remote-capture";
import { parseRemoteSignal } from "../../src/lib/remote-session";
import { cannotHostReason, sanitizeScreenCapability } from "../../src/lib/remote-capability";
import {
  onCaptureReadinessChange,
  parseProbe,
  readinessDiffers,
  refreshCaptureReadiness,
} from "../../desktop/src/main/capture-probe";
import { captureGap, capturePathAvailable } from "../../desktop/src/main/screen-capability";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const KUBUNTU = 'NAME="Ubuntu"\nVERSION_ID="26.04"\nID=ubuntu\nID_LIKE=debian\n';
const TLONIX = 'ID=nixos\nNAME=Tlonix\nVERSION_ID="26.11"\n';

check("the system's family decides whose package names apply", () => {
  assert.equal(captureFamily(KUBUNTU), "debian");
  assert.equal(captureFamily(TLONIX), "nix");
  assert.equal(captureFamily("ID=fedora\n"), "fedora");
  assert.equal(captureFamily('ID=cachyos\nID_LIKE="arch"\n'), "arch");
  assert.equal(captureFamily('ID=linuxmint\nID_LIKE="ubuntu debian"\n'), "debian");
  assert.equal(captureFamily("ID=void\n"), "other");
  assert.equal(captureFamily(""), "other");
});

check("a stock Kubuntu needs no launcher program, and the line names only real packages", () => {
  const line = captureInstallCommand("debian") ?? "";
  // The Kubuntu 26.04 package list has every one of these and no
  // gstreamer1.0-tools: the capture must not ask for it.
  for (const name of [
    "python3-gi",
    "gir1.2-gstreamer-1.0",
    "gstreamer1.0-pipewire",
    "gstreamer1.0-plugins-base",
    "gstreamer1.0-plugins-good",
  ])
    assert.match(line, new RegExp(`(^| )${name.replaceAll(".", "\\.")}( |$)`));
  assert.doesNotMatch(line, /gstreamer1\.0-tools/);
  assert.match(captureInstallCommand("fedora") ?? "", /pipewire-gstreamer/);
  assert.match(captureInstallCommand("arch") ?? "", /gst-plugin-pipewire/);
  assert.equal(captureInstallCommand("nix"), null);
  assert.equal(captureInstallCommand("other"), null);
  assert.equal(captureInstallCommand(undefined), null);
});

check("the helper's last word becomes one of four things a person can act on", () => {
  assert.equal(captureDetailFromStatus("missing-parts"), "missing-parts");
  assert.equal(captureDetailFromStatus("portal-unavailable"), "desktop");
  assert.equal(captureDetailFromStatus("no-stream"), "desktop");
  assert.equal(captureDetailFromStatus("no-frame"), "no-frame");
  assert.equal(captureDetailFromStatus("pipeline"), "stopped");
  assert.equal(captureDetailFromStatus("pipewire"), "stopped");
  // A refusal and a timeout are answers, not capture failures.
  assert.equal(captureDetailFromStatus("declined"), undefined);
  assert.equal(captureDetailFromStatus("timed-out"), undefined);
  assert.equal(captureDetailFromStatus(""), undefined);
});

check("each failure names its own next step", () => {
  const missing = captureAdvice({
    machineName: "Dell-1",
    detail: "missing-parts",
    family: "debian",
  });
  assert.match(missing.body, /not installed on Dell-1/);
  assert.equal(missing.command, captureInstallCommand("debian"));
  const tlonix = captureAdvice({ machineName: "Dell-2", detail: "missing-parts", family: "nix" });
  assert.match(tlonix.body, /tlonix update/);
  assert.equal(tlonix.command, null);
  const unknown = captureAdvice({ machineName: "Box", detail: "missing-parts" });
  assert.match(unknown.body, /GStreamer/);
  assert.equal(unknown.command, null);
  const bodies = (["missing-parts", "desktop", "no-frame", "stopped"] as const).map(
    (detail) => captureAdvice({ machineName: "Dell-1", detail, family: "debian" }).body,
  );
  assert.equal(new Set(bodies).size, 4, "four different explanations");
  for (const body of bodies) assert.match(body, /Dell-1/);
});

check("a host's signal keeps only the fixed words", () => {
  const parsed = parseRemoteSignal({
    type: "need-consent",
    reason: "cannot-capture",
    detail: "missing-parts",
    family: "debian",
    text: "<b>run this</b>",
  });
  assert.deepEqual(parsed, {
    ok: true,
    signal: {
      type: "need-consent",
      reason: "cannot-capture",
      detail: "missing-parts",
      family: "debian",
    },
  });
  // Words outside the list are dropped, not shown.
  assert.deepEqual(
    parseRemoteSignal({
      type: "need-consent",
      reason: "cannot-capture",
      detail: "sudo rm -rf /",
      family: "debian",
    }),
    { ok: true, signal: { type: "need-consent", reason: "cannot-capture" } },
  );
  // A detail belongs to a capture failure only.
  assert.deepEqual(
    parseRemoteSignal({ type: "need-consent", reason: "declined", detail: "missing-parts" }),
    { ok: true, signal: { type: "need-consent", reason: "declined" } },
  );
  assert.equal(asCaptureDetail("nope"), undefined);
  assert.equal(asCaptureFamily("nope"), undefined);
  assert.deepEqual(sanitizeCaptureParts(["gst-good", "gst-good", "x", 4, "python"]), [
    "gst-good",
    "python",
  ]);
  assert.deepEqual(sanitizeCaptureParts("gst-good"), []);
});

check(
  "the helper's answer decides readiness, and a desktop that shares nothing is not ready",
  () => {
    const ready = parseProbe(
      '{"ok": true, "path": "in-process", "missing": [], "screencast": 6, "remote": 2}\n',
      1,
    );
    assert.deepEqual(ready, {
      ok: true,
      missing: [],
      path: "in-process",
      screencast: 6,
      remote: 2,
      at: 1,
    });
    const lacking = parseProbe(
      '{"ok": false, "path": null, "missing": ["gst-typelib"], "screencast": 6, "remote": 2}',
      1,
    );
    assert.equal(lacking?.ok, false);
    assert.deepEqual(lacking?.missing, ["gst-typelib"]);
    const noDesktop = parseProbe(
      '{"ok": true, "path": "command", "missing": [], "screencast": 0, "remote": 0}',
      1,
    );
    assert.equal(noDesktop?.ok, false);
    assert.deepEqual(noDesktop?.missing, ["desktop-sharing"]);
    // Anything that is not the helper's line is no answer, never a no.
    assert.equal(parseProbe("Traceback (most recent call last):\n", 1), null);
    assert.equal(parseProbe("", 1), null);
    assert.equal(parseProbe('{"path": "in-process"}', 1), null);
  },
);

check("a Wayland session without the capture's parts does not claim it can share", () => {
  const env = { WAYLAND_DISPLAY: "wayland-1", XDG_RUNTIME_DIR: "/nonexistent-loki-test" };
  const lacking = parseProbe(
    '{"ok": false, "path": null, "missing": ["gst-typelib"], "screencast": 6, "remote": 2}',
  );
  assert.equal(capturePathAvailable(env, "linux", lacking), false);
  assert.deepEqual(captureGap(lacking).missing, ["gst-typelib"]);
  const ready = parseProbe(
    '{"ok": true, "path": "in-process", "missing": [], "screencast": 6, "remote": 2}',
  );
  assert.deepEqual(captureGap(ready), {});
  assert.deepEqual(captureGap(null), {});
});

check("the report reaches the card with the line to run, and only as fixed words", () => {
  const screen = sanitizeScreenCapability({
    graphical: true,
    portal: true,
    canShareScreen: false,
    missing: ["gst-typelib", "made-up"],
    family: "debian",
  });
  assert.deepEqual(screen, {
    graphical: true,
    portal: true,
    canShareScreen: false,
    missing: ["gst-typelib"],
    family: "debian",
  });
  const reason = cannotHostReason({
    name: "Dell-1",
    online: true,
    version: "0.8.111",
    screen,
    osName: "Ubuntu 26.04",
  });
  assert.match(reason ?? "", /Dell-1 is on/);
  assert.match(reason ?? "", /sudo apt install/);
  assert.doesNotMatch(reason ?? "", /offline/);
  // Nothing reported missing: no family is kept, and the note is the old one.
  assert.deepEqual(
    sanitizeScreenCapability({ graphical: true, portal: true, family: "debian", missing: [] }),
    { graphical: true, portal: true },
  );
  assert.equal(missingPartsSteps({ machineName: "X", missing: [], family: "debian" }), null);
  // Signing in again repairs this one: there is no line to run.
  assert.deepEqual(
    missingPartsSteps({ machineName: "X", missing: ["desktop-sharing"], family: "debian" })
      ?.command,
    null,
  );
  assert.match(
    missingPartsSteps({ machineName: "X", missing: ["desktop-sharing"], family: "debian" })?.text ??
      "",
    /does not offer its screen/,
  );
});

// A part installed a moment ago counts at once. The report used to carry the
// old answer until its own turn came, and Loki refused every try meanwhile.
const told = async () => {
  const lacking = parseProbe(
    '{"ok": false, "path": null, "missing": ["gstreamer-pipewire"], "screencast": 5, "remote": 2}',
    1,
  )!;
  const ready = parseProbe(
    '{"ok": true, "path": "in-process", "missing": [], "screencast": 5, "remote": 2}',
    2,
  )!;
  assert.equal(readinessDiffers(null, lacking), true, "the first answer is news");
  assert.equal(
    readinessDiffers(lacking, { ...lacking, at: 99 }),
    false,
    "the same answer later is not",
  );
  assert.equal(readinessDiffers(lacking, ready), true);
  assert.equal(
    readinessDiffers(ready, { ...ready, remote: 0 }),
    true,
    "losing control is news too",
  );

  let reports = 0;
  const stop = onCaptureReadinessChange(() => reports++);
  assert.equal((await refreshCaptureReadiness(async () => lacking))?.ok, false);
  assert.equal(reports, 1, "the first answer goes out at once");
  await refreshCaptureReadiness(async () => ({ ...lacking, at: 3 }));
  assert.equal(reports, 1, "an unchanged answer sends nothing");
  await refreshCaptureReadiness(async () => null);
  assert.equal(reports, 1, "no answer is not a no, and sends nothing");
  assert.equal((await refreshCaptureReadiness(async () => ready))?.ok, true);
  assert.equal(reports, 2, "the parts are there now: said at once");
  stop();
  await refreshCaptureReadiness(async () => lacking);
  assert.equal(reports, 2, "nobody is told after they stopped listening");
  n++;
  console.log("  ✓ a changed answer goes out at once, an unchanged one does not");
};

void told().then(
  () => console.log(`remote-capture: ${n} checks ok`),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
