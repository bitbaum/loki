/**
 * Each AI tool gets its own commands and no other's; a command its version
 * does not know is not typed again (R62). The refusals are the tools' own
 * words: Codex 0.174.0, Claude Code 2.1.357, Cursor 2026.12.15.
 */
import "./lib/state-dir";
import { connectorApprovals } from "@/lib/agents/connector-approvals";
import assert from "node:assert/strict";
import { commandOfKind, commandsFor, TOOL_KNOWLEDGE } from "@/config/agent-commands";
import {
  commandsInReference,
  commandsInTable,
  namesLokiTypes,
  noteRefusals,
  unknownCommands,
} from "@/lib/agents/command-lists";
import { findAdapter } from "@/lib/agents";
import { toolCommandsLine } from "@/lib/agents/tool-updates";
import { noteUnknownCommands, refusedCommands } from "@/lib/agents/unknown-commands";
import { LAUNCH_TOOLS } from "@/lib/agents/launch-registry";
import { sanitizePaneSessionFacts } from "@/db/schema/runtime-snapshots";
import { terminalTip } from "@/lib/terminal-tips";

// Every tool Loki can start has its commands, their source and the day.
for (const tool of LAUNCH_TOOLS) {
  const known = TOOL_KNOWLEDGE[tool.id as keyof typeof TOOL_KNOWLEDGE];
  assert.ok(known, `${tool.id} has an entry`);
  assert.match(known.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(known.source && known.resume && known.settings);
  for (const kind of ["model", "compact", "clear"] as const)
    assert.ok(commandOfKind(tool.id, kind), `${tool.id}: ${kind}`);
}

// The table says what Loki really starts them with. (Gemini's flags are read
// from the installed CLI's help, which CI does not have.)
const MODEL = { claude: "opus", codex: "gpt-6.2-sol", cursor: "gpt-6.2", grok: "grok-4.6" };
for (const id of ["claude", "codex", "cursor", "grok"] as const)
  for (const level of ["ask", "auto", "full"] as const) {
    const command = findAdapter(id)!.buildLaunchCommand({
      dir: "/tmp/x",
      model: MODEL[id],
      permission: level,
    } as never);
    const { access, model } = TOOL_KNOWLEDGE[id]!.start;
    assert.ok(command.includes(access[level]), `${id} ${level}: ${command}`);
    // Codex takes only a model its own installed list has, and CI has no Codex.
    if (id !== "codex") assert.ok(command.includes(model), `${id}: ${command}`);
  }

// Connector approvals in Codex's own words, the exceptions named (R58).
assert.equal(
  connectorApprovals(
    '[apps._default]\ndefault_tools_approval_mode = "approve"\n[apps.github]\ndefault_tools_approval_mode = "prompt"\n',
  ),
  "approve; github: prompt",
);
assert.equal(connectorApprovals('approval_policy = "never"\n'), null);
assert.equal(connectorApprovals('[apps.x]\ndefault_tools_approval_mode = "odd"'), null);

// Whatever a start, a resume or a switch sends, another tool's model never
// reaches the command (R34): the tool then starts on its own.
const FOREIGN = { claude: "gpt-6.2-sol", codex: "opus", grok: "claude-opus-5-6" };
for (const id of ["claude", "codex", "grok"] as const) {
  const command = findAdapter(id)!.buildLaunchCommand({ dir: "/tmp/x", model: FOREIGN[id] });
  assert.doesNotMatch(command, /--model/, `${id} never gets ${FOREIGN[id]}`);
}

// 21 Dec: /approvals was sent to a Codex that calls it /permissions.
assert.equal(commandOfKind("codex", "access")?.text, "/permissions");
assert.equal(commandOfKind("claude", "access"), null);

// A refusal is read at the start of a line; an agent writing about one is not.
assert.deepEqual(
  refusedCommands(
    `■ Unrecognized command '/permissions'. Type "/" for a list of supported commands.`,
  ),
  ["/permissions"],
);
assert.deepEqual(refusedCommands("  ⎿  Unknown command: /effort"), ["/effort"]);
assert.deepEqual(refusedCommands("Unknown command: summarize"), ["/summarize"]);
assert.deepEqual(refusedCommands("The CLI prints Unknown command: /model when it is old."), []);

// Refused once: kept for that version, the other name is used, and an update
// starts clean. What Loki would never type is not kept.
noteRefusals("codex", "codex-cli 0.175.0", "■ Unrecognized command '/permissions'.");
noteRefusals("codex", "codex-cli 0.175.0", "■ Unrecognized command '/deploy'.");
assert.deepEqual(unknownCommands("codex", "codex-cli 0.175.0", null), ["/permissions"]);
assert.deepEqual(unknownCommands("codex", "codex-cli 0.176.0", null), []);
noteUnknownCommands("codex", ["/permissions"]);
assert.equal(commandOfKind("codex", "access")?.text, "/approvals");
noteUnknownCommands("codex", ["/permissions", "/approvals"]);
assert.equal(commandOfKind("codex", "access"), null, "no name left: not offered, not typed");
assert.equal(commandOfKind("claude", "model")?.text, "/model", "another tool's list is its own");
noteUnknownCommands("codex", []);
assert.equal(commandOfKind("codex", "access")?.text, "/permissions");

// "/model opus" goes with /model.
noteUnknownCommands("claude", ["/model"]);
assert.equal(
  commandsFor("claude").some((c) => c.text.startsWith("/model")),
  false,
);
noteUnknownCommands("claude", null);

// The tool's own list wins over a refusal on a screen.
const reference = "### `/new`\nStart. Alias: `/clear`.\n### `/model <name>`\nSee `/usage`.\n";
assert.deepEqual(commandsInReference(reference), ["/new", "/clear", "/model"]);
assert.deepEqual(commandsInTable('{id:"usage",title:"Usage"},{id:"model",title:"Model",x:1}'), [
  "/usage",
  "/model",
]);
assert.deepEqual(
  unknownCommands("grok", "grok 2.0.0", [
    "/new",
    "/model",
    "/compact",
    "/login",
    "/usage",
    "/clear",
  ]),
  ["/session-info", "/status"],
);
assert.ok(namesLokiTypes("claude").includes("/model"));
assert.equal(namesLokiTypes("claude").includes("/model opus"), false);

// It travels with the session, and nothing else can.
assert.deepEqual(sanitizePaneSessionFacts({ unknownCommands: ["/x", "rm -rf /", 3] }), {
  unknownCommands: ["/x"],
});

// Said in words: on Compute, and in the session at the moment it happens.
const line = (version: string, commands?: { unknown: string[]; listed: boolean }) =>
  toolCommandsLine({ id: "codex", version, commands });
assert.match(line("codex-cli 0.174.0")!, /^Commands checked on 23 Dec 2026 for this version$/);
assert.match(line("codex-cli 0.175.0")!, /checked for version 0\.174\.0; one this version refuses/);
assert.match(
  line("0.175.0", { unknown: ["/permissions"], listed: false })!,
  /Not in it: \/permissions$/,
);
assert.equal(toolCommandsLine({ id: "opencode", version: "1.2.3" }), null);
const tip = terminalTip({
  screen: ["■ Unrecognized command '/permissions'. Type \"/\" for a list of supported commands."],
  agent: "codex",
  agentName: "Codex",
} as Parameters<typeof terminalTip>[0])!;
assert.equal(tip.title, "Codex does not know /permissions");
assert.match(tip.body, /uses \/approvals from now on/);
console.log("tool-knowledge: ok");
