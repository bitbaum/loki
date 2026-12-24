/**
 * Work addressed to one computer (PRD compute-continuity R915): a command that
 * names a computer is handed to that computer alone; one that names none goes
 * to any of them; a project's choice is written onto its work at the one place
 * every command is made; the runner says which computer it is when it asks.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mayClaim } from "@/lib/machines/identity";

const A = "11111111-aaaa-4bbb-8ccc-000000000001";
const B = "22222222-aaaa-4bbb-8ccc-000000000002";
assert.equal(mayClaim(null, A), true, "unaddressed work goes to any computer");
assert.equal(mayClaim(undefined, B), true);
assert.equal(mayClaim(B, B), true, "the named computer takes its work");
assert.equal(mayClaim(B, A), false, "another computer on the account never does");
assert.equal(mayClaim(B, "legacy:local"), false, "nor does an older app that sends no id");

const read = (p: string) => readFileSync(p, "utf8");

// The claim says the same in SQL, inside the locked read.
const queries = read("src/db/queries/pending-commands.ts");
assert.match(
  queries,
  /payload\}->>'machineId' IS NULL\s+OR \$\{pendingCommands\.payload\}->>'machineId' = \$\{runnerMachine\}/,
);
assert.match(
  queries,
  /: sql`\$\{pendingCommands\.payload\}->>'machineId' IS NULL`/,
  "no id: unaddressed only",
);
assert.match(queries, /channelFilter,\s+machineFilter,/, "the filter is part of the claim");
// Every command passes through the one place that addresses it.
assert.match(
  queries,
  /\.values\(\s*guardSinkRow\("pending_commands", \{ \.\.\.command, payload: await addressToMachine\(command\) \}\),?\s*\)/,
  "the addressed row still passes the secret guard",
);

// The poll route passes the asking computer on, and a legacy id counts as none.
const route = read("src/app/api/control/commands/route.ts");
assert.match(route, /searchParams\.get\("machine"\)/);
assert.match(route, /!isLegacyMachineId\(machine\) \? machine : undefined/);
assert.equal(route.match(/runnerMachine,\n/g)?.length, 2, "both claim calls carry it");

// The runner says which computer it is on every poll.
assert.match(read("desktop/src/main/poller.ts"), /params\.set\('machine', machineId\(\)\)/);

// A computer that never reported to the account cannot be chosen for a project.
assert.match(
  read("src/app/api/user-projects/[id]/route.ts"),
  /That computer is not on this account\./,
);

// The choice can be made on a phone: the project's Settings tab carries it,
// with the same component as the Inbox card, so the two never disagree.
const workspace = read("src/components/projects/ProjectWorkspaceView.tsx");
assert.match(workspace, /<ProjectRunsOn\s+userProjectId=\{userProject\.id\}/);
assert.match(read("src/components/control/ProjectProfile.tsx"), /<WhichComputer\s/);
assert.doesNotMatch(read("src/components/control/ProjectProfile.tsx"), /ownComputers/);

// Going back to the default is a stored change: a key left out saves nothing.
assert.match(
  read("src/app/api/user-projects/[id]/route.ts"),
  /z\.enum\(BUILDER_PREFS\)\.nullable\(\)/,
);
for (const file of ["control/ProjectProfile.tsx", "projects/ProjectRunsOn.tsx"])
  assert.doesNotMatch(read(`src/components/${file}`), /Pref: (?:stored|\w+) \?\? undefined/);

// The project's Settings tab shows and sets the model.
assert.match(workspace, /modelPref=\{userProject\.modelPref\}/);

console.log("addressed-commands: ok");
