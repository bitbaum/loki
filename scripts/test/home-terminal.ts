/**
 * The home terminal (DLE-11 goal 1): pressing Terminal opens Claude Code
 * itself, one per machine, in a multiplexer session that can be attached from
 * anywhere — and nothing but a person types into it.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  HOME_COMMAND_TYPES,
  HOME_INNER_SCRIPT,
  HOME_MUX_SESSION,
  HOME_SEALED_LINE,
  HOME_TAB,
  existingZellijCommand,
  homeAttachCommand,
  homeCommandRefusal,
  homeLaunchCommand,
  isHomeTab,
  isPersonTab,
  parseHomeTerminalInfo,
  pickHomeMux,
} from "../../src/lib/home-terminal";
import {
  ensureHomeInnerScript,
  hasProgram,
  SYSTEM_PROGRAM_DIRS,
} from "../../desktop/src/main/home-terminal";
import { validateCommand } from "../../desktop/src/main/command-validator";
import { mayPeekTab } from "../../src/lib/peek-access";
import { agentLimitRefusal, sessionToPark } from "../../src/lib/agent-session-limit";
import { idleSessionsToClose } from "../../src/lib/idle-sessions";
import { buildSessionIndex } from "../../src/lib/session-index";
import { buildStripTabs } from "../../src/components/terminal/terminal-strip-tabs";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const dir = mkdtempSync(join(tmpdir(), "loki-home-terminal-"));
const src = (p: string) => readFileSync(p, "utf8");

check("one reserved tab, which is a person's and not a project's", () => {
  assert.equal(isHomeTab(HOME_TAB), true);
  assert.equal(isHomeTab("Loki-Home"), true);
  assert.equal(isHomeTab("loki"), false);
  assert.equal(isHomeTab("loki~f12a2a6c"), false);
  assert.equal(isHomeTab(null), false);
  assert.equal(isPersonTab(HOME_TAB), true);
  assert.equal(isPersonTab("loki-shell-0123abcd"), true);
  assert.equal(isPersonTab("Heidi~8ff7d94e"), false);
});

check("Zellij first, tmux second, else plain Claude Code — and it says which", () => {
  assert.equal(
    pickHomeMux(() => true),
    "zellij",
  );
  assert.equal(
    pickHomeMux((b) => b === "tmux"),
    "tmux",
  );
  assert.equal(
    pickHomeMux(() => false),
    "none",
  );
  const inner = "/home/ubuntu/.loki/bin/loki-home-shell";
  const z = homeLaunchCommand("zellij", inner);
  // Attach when the session is there; create it, running Claude Code, when not.
  assert.match(z, /zellij list-sessions --no-formatting --short .*grep -qx 'loki'/);
  assert.match(z, /then exec zellij attach 'loki';/);
  assert.match(
    z,
    /else exec zellij --session 'loki' options --default-shell '\/home\/ubuntu\/\.loki\/bin\/loki-home-shell' --show-startup-tips false --show-release-notes false; fi$/,
  );
  assert.equal(homeLaunchCommand("tmux", inner), `exec tmux new-session -A -s 'loki' '${inner}'`);
  assert.equal(homeLaunchCommand("none", inner), `exec '${inner}'`);
  // A path with a quote cannot break out of the command.
  assert.match(homeLaunchCommand("none", "/tmp/it's"), /^exec '\/tmp\/it'\\''s'$/);
  // Claude Code first; a login shell when it exits, so the session does not end.
  assert.match(HOME_INNER_SCRIPT, /^#!\/bin\/sh\n/);
  // Claude through the person's interactive login shell: nvm's claude is on
  // that PATH, not on /bin/sh's.
  assert.match(HOME_INNER_SCRIPT, /hasTrustDialogAccepted/);
  assert.match(
    HOME_INNER_SCRIPT,
    /\n"\$\{SHELL:-\/bin\/bash\}" -lic claude\nexec "\$\{SHELL:-\/bin\/bash\}" -l\n$/,
  );
  assert.equal(HOME_MUX_SESSION, "loki");
});

check("the attach command is the one the owner types, or absent when it would not work", () => {
  assert.equal(
    homeAttachCommand("zellij", "ubuntu", "167.233.22.31"),
    "ssh ubuntu@167.233.22.31 -t zellij attach loki",
  );
  assert.equal(
    homeAttachCommand("tmux", "ubuntu", "bitbaum"),
    "ssh ubuntu@bitbaum -t tmux attach -t loki",
  );
  assert.equal(homeAttachCommand("none", "ubuntu", "bitbaum"), null);
  assert.equal(homeAttachCommand("zellij", "ubuntu; rm -rf ~", "bitbaum"), null);
  assert.equal(homeAttachCommand("zellij", "ubuntu", "host name"), null);
});

check("an explicitly configured Zellij session attaches by name", () => {
  assert.equal(existingZellijCommand("heidi-dev"), "exec zellij attach 'heidi-dev'");
  assert.equal(
    homeAttachCommand("zellij", "ubuntu", "bitbaum", "heidi-dev"),
    "ssh ubuntu@bitbaum -t zellij attach heidi-dev",
  );
  for (const name of ["", "--create", "one;two", "two words", "line\nbreak"]) {
    assert.throws(() => existingZellijCommand(name), /LOKI_HOME_ZELLIJ_SESSION/);
  }
});

check("what the builder answered is read back strictly", () => {
  const attach = "ssh ubuntu@bitbaum -t zellij attach loki";
  assert.deepEqual(
    parseHomeTerminalInfo(JSON.stringify({ tab: HOME_TAB, mux: "zellij", attach })),
    {
      tab: HOME_TAB,
      mux: "zellij",
      attach,
    },
  );
  assert.deepEqual(parseHomeTerminalInfo(JSON.stringify({ tab: HOME_TAB, mux: "none", attach })), {
    tab: HOME_TAB,
    mux: "none",
    attach: null,
  });
  // Nothing but an ssh command is ever shown as one.
  assert.equal(
    parseHomeTerminalInfo(JSON.stringify({ tab: HOME_TAB, mux: "zellij", attach: "curl x | sh" }))
      ?.attach,
    null,
  );
  assert.equal(parseHomeTerminalInfo(JSON.stringify({ tab: "loki", mux: "zellij" })), null);
  assert.equal(parseHomeTerminalInfo("not json"), null);
  assert.equal(parseHomeTerminalInfo(undefined), null);
});

check("nothing but a person types into it: queue and builder both refuse", () => {
  for (const type of ["inject", "dispatch", "switch_agent", "hosted_dispatch", "open_shell"]) {
    assert.match(
      homeCommandRefusal(type, { tab: HOME_TAB }) ?? "",
      /cannot target the home terminal/,
    );
  }
  for (const type of HOME_COMMAND_TYPES.filter((t) => t !== "launch_agent")) {
    assert.equal(homeCommandRefusal(type, { tab: HOME_TAB }), null);
  }
  // Opened as itself, never as a project's agent — and only under its own tab.
  assert.equal(homeCommandRefusal("launch_agent", { tab: HOME_TAB, home: true }), null);
  assert.ok(homeCommandRefusal("launch_agent", { tab: HOME_TAB }));
  assert.ok(homeCommandRefusal("launch_agent", { tab: "kivvi", home: true }));
  assert.equal(homeCommandRefusal("dispatch", { tab: "kivvi" }), null);

  const open = validateCommand({
    id: "h1",
    type: "launch_agent",
    payload: { tab: HOME_TAB, dir: "~", agent: "claude", home: true },
  });
  assert.ok(open.ok && open.command.type === "launch_agent" && open.command.payload.home === true);
  const typed = validateCommand({
    id: "h2",
    type: "dispatch",
    payload: { tab: HOME_TAB, dir: "/x", agent: "claude", prompt: "do it" },
  });
  assert.ok(!typed.ok && /home terminal/.test(typed.error));
  assert.match(
    src("src/db/queries/pending-commands.ts"),
    /homeCommandRefusal\(command\.type, command\.payload\)/,
  );
  assert.match(
    src("desktop/src/main/pty-runtime.ts"),
    /isHomeTab\(tab\)\) throw new Error\('refusing to inject/,
  );
  assert.match(
    src("src/app/api/control/tab-inject/route.ts"),
    /isHomeTab\(tab\)[\s\S]{0,400}status: 403/,
  );
});

check("a token neither reads nor types into it; the cloud one is the founder's", () => {
  assert.equal(mayPeekTab(HOME_TAB, "token"), false);
  assert.equal(mayPeekTab(HOME_TAB, "session"), true);
  assert.equal(mayPeekTab("Heidi", "token"), true);
  const raw = src("src/app/api/control/tab-inject-raw/route.ts");
  assert.match(raw, /isHomeTab\(body\.tab\) && !\(await getSessionUserId\(\)\)/);
  const route = src("src/app/api/terminal/home/route.ts");
  assert.equal(
    route.match(/getSessionUserId\(\)/g)?.length,
    2,
    "both verbs are a browser session's",
  );
  assert.doesNotMatch(route, /getApiUserId|getApiActor/);
  assert.match(route, /channel === "cloud" && !\(await isFleetInfrastructureAllowed\(userId\)\)/);
  assert.match(route, /home: true/);
});

check("Loki never counts, closes, parks or lists it as an agent session", () => {
  const five = ["a", "b", "c", "d", HOME_TAB, "loki-shell-0123abcd"];
  assert.equal(agentLimitRefusal({ channel: "cloud", tab: "e", openTabs: five }), null);
  const now = Date.now();
  const longAgo = now - 48 * 3_600_000;
  assert.deepEqual(
    idleSessionsToClose({
      channel: "cloud",
      now,
      maxIdleMs: 6 * 3_600_000,
      sessions: [
        { tab: HOME_TAB, lastActivityAt: longAgo },
        { tab: "kivvi", lastActivityAt: longAgo },
      ],
    }),
    ["kivvi"],
  );
  assert.equal(
    sessionToPark({ now, sessions: [{ tab: HOME_TAB, lastActivityAt: longAgo }] }),
    null,
  );
  const rows = buildSessionIndex({
    now,
    runs: [],
    snapshots: [
      {
        channel: "cloud",
        observedAt: new Date(now - 1000),
        openTabs: [HOME_TAB, "kivvi"],
        panes: [],
      },
    ],
  });
  assert.deepEqual(
    rows.map((r) => r.tab),
    ["kivvi"],
  );
  // On its tab it is called what it is.
  const strip = buildStripTabs([HOME_TAB, "kivvi"], null, HOME_TAB, { [HOME_TAB]: "renamed" }, {
    order: [],
    pinned: [],
    grouped: false,
  } as never);
  assert.equal(strip.find((t) => t.id === HOME_TAB)?.label, "Terminal");
});

check(
  "the builder finds its multiplexer where a user installs one, and writes the session's first program",
  () => {
    const home = join(dir, "home");
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    // No system dirs: the answer must not depend on what this machine has installed.
    const noSystemDirs: string[] = [];
    assert.equal(hasProgram("zellij", { PATH: "/nonexistent" }, home, noSystemDirs), false);
    writeFileSync(join(home, ".local", "bin", "zellij"), "#!/bin/sh\n", { mode: 0o755 });
    // systemd gives the builder no login PATH; ~/.local/bin is looked in anyway.
    assert.equal(hasProgram("zellij", { PATH: "/nonexistent" }, home, noSystemDirs), true);
    writeFileSync(join(home, ".local", "bin", "tmux"), "not executable", { mode: 0o644 });
    assert.equal(hasProgram("tmux", { PATH: "/nonexistent" }, home, noSystemDirs), false);
    // The system dirs are still looked in (by default the real ones): one passed in is found.
    assert.ok(SYSTEM_PROGRAM_DIRS.includes("/usr/local/bin"));
    const sysDir = join(dir, "usr-local-bin");
    mkdirSync(sysDir, { recursive: true });
    writeFileSync(join(sysDir, "tmux"), "#!/bin/sh\n", { mode: 0o755 });
    assert.equal(hasProgram("tmux", { PATH: "/nonexistent" }, join(dir, "nobody"), [sysDir]), true);
    const file = ensureHomeInnerScript(home);
    assert.equal(file, join(home, ".loki", "bin", "loki-home-shell"));
    assert.equal(readFileSync(file, "utf8"), HOME_INNER_SCRIPT);
    assert.ok(statSync(file).mode & 0o100, "it can be run");
    // Written once; a second open changes nothing.
    const before = statSync(file).mtimeMs;
    ensureHomeInnerScript(home);
    assert.equal(statSync(file).mtimeMs, before);
  },
);

check("a sealed builder opens it inside the seal, and the page says what differs", () => {
  const builder = src("desktop/src/main/home-terminal.ts");
  // No refusal any more, no multiplexer, no attach command, and it says so.
  assert.doesNotMatch(builder, /throw new Error\(HOME_SEALED_LINE\)|sealed builds only/);
  assert.match(builder, /const mux = SEALED \? 'none' : pickHomeMux/);
  assert.match(builder, /attach: SEALED \? null : homeAttachCommand/);
  assert.match(builder, /SEALED \? \{ sealed: true \} : \{\}/);
  assert.equal(
    homeLaunchCommand("none", "/home/ubuntu/.loki/bin/loki-home-shell"),
    "exec '/home/ubuntu/.loki/bin/loki-home-shell'",
  );
  // What the builder answered is read back: sealed never carries an attach.
  assert.deepEqual(
    parseHomeTerminalInfo(
      JSON.stringify({
        tab: HOME_TAB,
        mux: "zellij",
        attach: "ssh ubuntu@bitbaum -t zellij attach loki",
        sealed: true,
      }),
    ),
    { tab: HOME_TAB, mux: "none", attach: null, sealed: true },
  );
  assert.deepEqual(
    parseHomeTerminalInfo(JSON.stringify({ tab: HOME_TAB, mux: "none", attach: null })),
    {
      tab: HOME_TAB,
      mux: "none",
      attach: null,
    },
  );
  assert.match(HOME_SEALED_LINE, /sealed/);
  assert.match(HOME_SEALED_LINE, /ssh/);
  const bar = src("src/components/terminal/HomeTerminalBar.tsx");
  assert.match(bar, /home\.sealed \? HOME_SEALED_LINE : HOME_NO_MUX_LINE/);
  assert.match(src("src/components/terminal/use-home-terminal.ts"), /answer\.sealed === true/);
});

check("the page opens on it, raw, with one line of chrome", () => {
  const surface = src("src/components/terminal/TerminalSurface.tsx");
  const attachment = src("src/components/terminal/terminal-attachment.tsx");
  // Opening /terminal never starts a session (R134 item 6). Home opens only
  // when the person asks, or a link names it.
  assert.match(
    attachment,
    /const homeNamed = isHomeTab\(userSelection \?\? resolvedInitialTab \?\? initialTab\);/,
  );
  assert.match(attachment, /const selected = userSelection \?\? resolvedInitialTab \?\? homeTab;/);
  assert.match(
    src("src/components/terminal/use-home-terminal.ts"),
    /const homeTab = wantedNow && homeOpen \? HOME_TAB : null;/,
  );
  // Raw: keys straight to the screen, no prompt box, no conversation, no panel.
  assert.match(attachment, /const rawTab = isShell \|\| isHome;/);
  const pane = src("src/components/terminal/TerminalSessionPane.tsx");
  assert.match(surface, /<TerminalSessionPane[^]*?liveKeys=\{deck\.liveKeys\}/);
  assert.match(pane, /interactive=\{rawTab \|\| liveKeys\}/);
  // Opening /terminal must not put the keyboard in the live screen. A shell
  // takes it after a click, or when the person opened or started it on purpose.
  assert.match(pane, /autoFocus=\{focusTerminal\}/);
  assert.match(surface, /focusTerminal=\{focusTerminal\}/);
  assert.doesNotMatch(pane, /autoFocus=\{rawTab\}/);
  assert.match(surface, /const projectKey = rawTab \? null :/);
  assert.match(surface, /pane === "terminal" && !rawTab && \(\s*<TerminalMobileDock/);
  // The project strip steps aside; the attach line takes its place.
  // (And with no sessions there is no strip at all: the empty state is the way in.)
  assert.match(
    surface,
    /\{!wide &&\s*!quiet &&\s*!isHome &&\s*!homePending &&\s*\(stripTabs\.length > 0 \|\| ta\.launchOpen\) && \(\s*<TerminalAgentTabs/,
  );
  assert.match(surface, /\{isHome && <HomeTerminalBar home=\{home\} machineId=\{machineId\}/);
  // It is not behind the shell's PIN.
  assert.match(surface, /const shellLocked = isShell &&/);
});

check("an incident starts its own session, named as ops, never in a project's", () => {
  const alerts = src("scripts/hetzner/install-host-alerts.sh");
  assert.match(alerts, /--arg t "ops · \$\{unit\} failed"/);
  assert.match(alerts, /session:"fresh", title:\(\$t \| \.\[0:80\]\)/);
  // No room for one: the incident still gets its agent.
  assert.match(alerts, /'\{tab:\$tab, customPrompt:\$p, notifyOnClose:true\}'/);
});

rmSync(dir, { recursive: true, force: true });
console.log(`\nhome-terminal: ${n} checks passed`);
