/**
 * What a computer's page says can be done with it from another device: one
 * row per part, from what that computer itself reported. Being on is never
 * shown as being ready, a part it did not report is never guessed, and the
 * permission the desktop keeps never leaves the computer.
 * Run: npx tsx scripts/test/machine-reach.ts
 */
import assert from "node:assert/strict";
import {
  machineReach,
  reachLine,
  type ReachInput,
  type ReachPart,
} from "../../src/lib/machines/reach";
import { sanitizeMachineInfo } from "../../src/lib/machine-info";
import { sanitizeScreenCapability, type ScreenCapability } from "../../src/lib/screen-report";
import { parseProbe } from "../../desktop/src/main/capture-probe";
import {
  controlReport,
  helperCapabilityFrom,
  standingReport,
} from "../../desktop/src/main/screen-capability";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const READY: ScreenCapability = {
  graphical: true,
  portal: true,
  canShareScreen: true,
  canControl: true,
  standing: { view: false, control: false },
};
const on = (more: Partial<ReachInput> = {}): ReachInput => ({
  name: "Dell-1",
  online: true,
  takesWork: true,
  version: "0.8.111",
  osName: "Ubuntu 26.04",
  screen: READY,
  ...more,
});
const row = (parts: ReachPart[] | null, id: ReachPart["id"]): ReachPart => {
  const found = parts?.find((p) => p.id === id);
  assert.ok(found, `no row for ${id}`);
  return found;
};

check("a computer that is off has no rows", () => {
  assert.equal(machineReach(on({ online: false, takesWork: false })), null);
});

check("on and able: three rows, and each says the question waits at that computer", () => {
  const parts = machineReach(on());
  assert.deepEqual(
    parts?.map((p) => [p.id, p.state, p.word]),
    [
      ["terminal", "ready", "Ready"],
      ["screen", "ready", "Ready"],
      ["control", "ready", "Ready"],
    ],
  );
  assert.equal(row(parts, "terminal").note, undefined);
  assert.match(row(parts, "screen").note ?? "", /asks at that computer first/);
  assert.match(row(parts, "control").note ?? "", /asks at that computer first/);
});

check("without asking is said only where the desktop still keeps the earlier yes", () => {
  const kept = machineReach(
    on({ allowViewAway: true, screen: { ...READY, standing: { view: true, control: false } } }),
  );
  assert.match(row(kept, "screen").note ?? "", /without asking while that computer is unlocked/);
  // Allowed for the screen is not allowed for keyboard and mouse.
  assert.match(row(kept, "control").note ?? "", /asks at that computer first/);

  const notKept = machineReach(on({ allowViewAway: true, allowControlAway: true }));
  assert.match(row(notKept, "screen").note ?? "", /desktop of that computer asks once more/);
  assert.match(row(notKept, "control").note ?? "", /desktop of that computer asks once more/);

  // A desktop with no question of its own reports nothing to keep.
  const x11: ScreenCapability = {
    graphical: true,
    portal: true,
    canShareScreen: true,
    canControl: true,
  };
  const noQuestion = machineReach(on({ allowViewAway: true, allowControlAway: true, screen: x11 }));
  assert.match(row(noQuestion, "screen").note ?? "", /shows without asking/);
  assert.match(row(noQuestion, "control").note ?? "", /work without asking/);
});

check("keyboard and mouse say why not, and what to do where there is something to do", () => {
  const lacking = (controlLack: ScreenCapability["controlLack"]) =>
    row(machineReach(on({ screen: { ...READY, canControl: false, controlLack } })), "control");
  assert.equal(lacking("xdotool").state, "todo");
  assert.match(lacking("xdotool").note ?? "", /Install xdotool on Dell-1/);
  assert.equal(lacking("desktop-input").state, "no");
  assert.match(lacking("desktop-input").note ?? "", /desktop on Dell-1 does not let apps/);
  assert.equal(lacking("system").state, "no");
  assert.match(lacking("system").note ?? "", /Linux computers for now/);
  // The screen itself stays ready: watching works.
  const parts = machineReach(
    on({ screen: { ...READY, canControl: false, controlLack: "system" } }),
  );
  assert.equal(row(parts, "screen").state, "ready");
});

check("a part the computer did not report is not guessed", () => {
  const older = machineReach(
    on({ screen: { graphical: true, portal: true, canShareScreen: true } }),
  );
  assert.equal(row(older, "control").state, "unknown");
  assert.equal(row(older, "control").word, "Not reported");
  // Before it reported this, a computer without the Linux desktop's service
  // was told that keyboard and mouse are not supported there. It still is.
  const elsewhere = machineReach(
    on({ screen: { graphical: true, portal: false, canShareScreen: true } }),
  );
  assert.equal(row(elsewhere, "control").state, "no");
  assert.match(row(elsewhere, "control").note ?? "", /not supported on this computer yet/);
});

check(
  "a screen that cannot be shown names the line to run, and keyboard and mouse wait for it",
  () => {
    const screen = sanitizeScreenCapability({
      graphical: true,
      portal: true,
      canShareScreen: false,
      missing: ["gst-typelib"],
      family: "debian",
      canControl: true,
    });
    const parts = machineReach(on({ screen }));
    assert.equal(row(parts, "terminal").state, "ready");
    assert.equal(row(parts, "screen").state, "todo");
    assert.equal(row(parts, "screen").word, "Not ready");
    // The line to run stands apart from its sentence: a page shows it as a
    // command, and a person copies it whole.
    assert.match(row(parts, "screen").note ?? "", /run this line, then try again\.$/);
    assert.doesNotMatch(row(parts, "screen").note ?? "", /sudo/);
    assert.match(row(parts, "screen").command ?? "", /^sudo apt install /);
    // An AI tool reads both in the one line.
    assert.match(
      reachLine(parts ?? []),
      /its screen not ready \(Dell-1 is on, .* then try again\. sudo apt install [^)]+\); its keyboard/,
    );
    assert.equal(row(parts, "control").state, "todo");
    assert.match(row(parts, "control").note ?? "", /need its screen first/);
  },
);

check("a server has a terminal and no screen, and no row for keyboard and mouse", () => {
  const parts = machineReach(
    on({
      name: "hetzner-1",
      headless: true,
      screen: { graphical: false, portal: false, canShareScreen: false },
    }),
  );
  assert.deepEqual(
    parts?.map((p) => [p.id, p.state]),
    [
      ["terminal", "ready"],
      ["screen", "no"],
    ],
  );
  assert.match(row(parts, "screen").note ?? "", /no graphical session/);
});

check("reporting but not connected: no part is called ready", () => {
  const parts = machineReach(on({ takesWork: false }));
  assert.deepEqual(
    parts?.map((p) => p.state),
    ["todo", "todo", "todo"],
  );
  assert.match(row(parts, "terminal").note ?? "", /cannot send it work/);
  assert.match(row(parts, "screen").note ?? "", /that connection/);
  // What was already not possible keeps its own reason.
  const mac = machineReach(
    on({ takesWork: false, screen: { ...READY, canControl: false, controlLack: "system" } }),
  );
  assert.equal(row(mac, "control").state, "no");
});

check("a list of computers says the same rows in one line, each with its note", () => {
  assert.equal(
    reachLine(machineReach(on()) ?? []),
    "terminal ready; its screen ready (It asks at that computer first.); " +
      "its keyboard and mouse ready (It asks at that computer first.)",
  );
  assert.equal(
    reachLine(
      machineReach(on({ screen: { graphical: true, portal: true, canShareScreen: true } })) ?? [],
    ),
    "terminal ready; its screen ready (It asks at that computer first.); " +
      "its keyboard and mouse not reported (That computer has not said yet whether they work.)",
  );
  // Reporting, and nothing sent to it arrives: the line says so, and no part says ready.
  const waiting = reachLine(machineReach(on({ takesWork: false })) ?? []);
  assert.match(waiting, /^terminal not ready \(This computer is reporting/);
  for (const said of waiting.split("; ")) assert.match(said, /not ready/);
});

check("the report keeps what the computer said, in fixed words, and nothing else", () => {
  assert.deepEqual(
    sanitizeScreenCapability({
      graphical: true,
      portal: true,
      canShareScreen: true,
      canControl: true,
      controlLack: "xdotool",
      standing: { view: true, control: false, token: "never-kept" },
      extra: "dropped",
    }),
    {
      graphical: true,
      portal: true,
      canShareScreen: true,
      canControl: true,
      standing: { view: true, control: false },
    },
  );
  // Why not is kept only with a no, and only as one of the fixed words.
  assert.deepEqual(
    sanitizeScreenCapability({
      graphical: true,
      portal: false,
      canControl: false,
      controlLack: "system",
    }),
    { graphical: true, portal: false, canControl: false, controlLack: "system" },
  );
  assert.deepEqual(
    sanitizeScreenCapability({
      graphical: true,
      portal: true,
      canControl: false,
      controlLack: "<b>made up</b>",
    }),
    { graphical: true, portal: true, canControl: false },
  );
  // A broken part is left out and the rest is kept: absent, never a default.
  assert.deepEqual(
    sanitizeScreenCapability({
      graphical: true,
      portal: true,
      canControl: "yes",
      standing: { view: "yes", control: true },
    }),
    { graphical: true, portal: true },
  );
});

check("a heartbeat carries the whole report to the computer's own row", () => {
  const info = sanitizeMachineInfo({
    hostname: "dell-1",
    platform: "linux",
    cpus: 8,
    memTotalMb: 16000,
    memAvailableMb: 8000,
    screen: READY,
  });
  assert.deepEqual(info?.screen, READY);
});

check("the screen helper's file is read with the same reading, while it is fresh", () => {
  const now = 1_000_000;
  const file = (at: unknown, more: Record<string, unknown> = {}) =>
    JSON.stringify({ ...READY, ...more, at });
  assert.deepEqual(helperCapabilityFrom(file(now - 5_000), now), READY);
  assert.deepEqual(helperCapabilityFrom(file(now - 5_000, { extra: 1 }), now), READY);
  assert.equal(helperCapabilityFrom(file(now - 31_000), now), null);
  assert.equal(helperCapabilityFrom(file("now"), now), null);
  assert.equal(helperCapabilityFrom("not json", now), null);
  assert.equal(helperCapabilityFrom("null", now), null);
});

check("a computer says whether its keyboard and mouse can be used, and never guesses", () => {
  const wayland = { WAYLAND_DISPLAY: "wayland-1" };
  const probe = (line: string) => parseProbe(line, 1);
  const has = (programs: string[]) => (name: string) => programs.includes(name);

  assert.deepEqual(controlReport({}, "darwin"), { canControl: false, controlLack: "system" });
  assert.deepEqual(controlReport({}, "win32"), { canControl: false, controlLack: "system" });

  // Wayland: the desktop's own input interface decides it.
  assert.deepEqual(
    controlReport(
      wayland,
      "linux",
      probe('{"ok": true, "path": "in-process", "missing": [], "screencast": 5, "remote": 2}'),
    ),
    { canControl: true },
  );
  assert.deepEqual(
    controlReport(
      wayland,
      "linux",
      probe('{"ok": true, "path": "in-process", "missing": [], "screencast": 5, "remote": 0}'),
    ),
    { canControl: false, controlLack: "desktop-input" },
  );
  // No answer yet, or a helper that could not ask the desktop, is not a no.
  assert.deepEqual(controlReport(wayland, "linux", null), {});
  assert.deepEqual(
    controlReport(
      wayland,
      "linux",
      probe('{"ok": false, "path": null, "missing": ["python-gi"], "screencast": 0, "remote": 0}'),
    ),
    {},
  );

  // X11: one program, found or not.
  const x11 = { DISPLAY: ":0" };
  assert.deepEqual(controlReport(x11, "linux", null, has(["xdotool"])), { canControl: true });
  assert.deepEqual(controlReport(x11, "linux", null, has([])), {
    canControl: false,
    controlLack: "xdotool",
  });
  assert.deepEqual(controlReport({}, "linux", null, has(["xdotool"])), {});
});

check("only whether the desktop keeps the yes is reported, never the permission", () => {
  const kept = "portal-restore-value-that-must-stay-on-the-computer";
  const read = (mode: "view" | "control") => (mode === "view" ? kept : "");
  const report = standingReport({ WAYLAND_DISPLAY: "wayland-1" }, "linux", read);
  assert.deepEqual(report, { standing: { view: true, control: false } });
  assert.doesNotMatch(JSON.stringify(report), /portal-restore-value/);
  // Only a Wayland desktop has a question of its own to remember.
  assert.deepEqual(standingReport({ DISPLAY: ":0" }, "linux", read), {});
  assert.deepEqual(standingReport({}, "darwin", read), {});
});

/** What an AI tool reads when it asks for the list of computers. */
async function listForAgents() {
  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
  const { MCP_TOOLS } = await import("../../src/lib/mcp/tools");
  const device = {
    name: "Dell-1",
    kind: "laptop",
    online: true,
    memFreeGb: null,
    memTotalGb: null,
    diskFreeGb: null,
    diskTotalGb: null,
    tools: [],
    zellijSessions: [],
    offload: null,
    reach: machineReach(on()),
  };
  const off = { ...device, name: "Dell-2", online: false, reach: null };
  const answer = await MCP_TOOLS.loki_machines.run({}, {
    userId: "u-1",
    services: { machines: async () => [device, off] },
  } as never);
  const text = (answer.content[0] as { text: string }).text;
  assert.match(
    text,
    /^- Dell-1: online · laptop · from another device: terminal ready; its screen ready \(It asks at that computer first\.\); its keyboard and mouse ready/m,
  );
  // One that is off says nothing about what could be done with it.
  assert.match(text, /^- Dell-2: offline · laptop$/m);
  n++;
  console.log("  ✓ an AI tool that lists the computers reads the same rows, with their notes");
}

listForAgents()
  .then(() => console.log(`machine-reach: ${n} checks passed`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
