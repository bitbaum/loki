/**
 * No raw child-process error text in the runner: every `e.message`,
 * `.stderr` or `.stdout` in the runner's code reaches a console line, a
 * command result or a run's failure only through redactSecrets /
 * redactedErrorText (src/lib/secret-redact.ts).
 *
 * 2026-12-13: "[box-prepare] git sync failed for …: ${e.message}" put Node's
 * "Command failed: git -c http…extraheader=AUTHORIZATION: basic <b64> …" in
 * the journal, and the same message became a run's failure text. The rule is
 * in docs/security/secret-redaction.md.
 * Run: npx tsx scripts/test/no-raw-child-errors.ts
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOTS = [
  "src/lib/agent-execution",
  "src/lib/hosted-runner",
  "src/lib/orchestration",
  "scripts/box-runner.ts",
  "desktop/src/main/salvage-ship.ts",
  // The runner's dispatch path: a failed clone's error becomes the command's
  // failure text here (Dev Nerd, 2026-12: a base64 token header shown in Loki).
  "desktop/src/main/lane-workspace.ts",
  "desktop/src/main/pty-runtime.ts",
  "desktop/src/main/poller.ts",
];

/**
 * Lines that read a child's output as DATA (parsed, never shown) or that
 * redact it on the following lines. Each says why. Keyed by file and a
 * fragment of the line.
 */
const ALLOWED: { file: string; fragment: string; why: string }[] = [
  {
    file: "src/lib/agent-execution/box-watch.ts",
    fragment: 'lookup.stdout.trim().split("|")',
    why: "podman's status fields, parsed into values; never logged as text",
  },
  {
    file: "src/lib/agent-execution/lane-close.ts",
    fragment: "r.stdout.trim().split(/\\s+/)",
    why: "podman inspect fields, parsed into values; never logged as text",
  },
  {
    file: "src/lib/agent-execution/sandbox.ts",
    fragment: 'looked.stdout.trim().split("|")',
    why: "podman inspect's status, pid, folder and tab label, parsed and never shown",
  },
  {
    file: "src/lib/agent-execution/box-workspace.ts",
    fragment: "const stderr = (e as { stderr?: unknown }).stderr;",
    why: "runAuthedGit: written out only through redactSecrets on the next lines",
  },
  {
    file: "src/lib/agent-execution/base-branch-fetch.ts",
    fragment: ".then((r) => r.stdout.trim())",
    why: "git's branch name and yes/no answers, parsed as values; failures go through redactedErrorText",
  },
  {
    file: "src/lib/agent-execution/send-work.ts",
    fragment: "return (await call).stdout.trim();",
    why: "git's ids and the changes read for keys, never shown; failures go through commandFailure",
  },
  {
    file: "src/lib/agent-execution/session-tmp.ts",
    fragment: "oldSessionTmpVolumes(listed.stdout, now)",
    why: "podman's volume names, parsed into the ones to remove; never shown",
  },
  {
    file: "desktop/src/main/salvage-ship.ts",
    fragment: ".stdout.trim()",
    why: "git/gh stdout parsed as values (branch, sha, PR url); failures go through commandFailure, which redacts",
  },
  {
    file: "desktop/src/main/salvage-ship.ts",
    fragment: "out.stdout",
    why: "gh's PR url / JSON, parsed; never an error text",
  },
];

const RAW =
  /\b(?:e|err|error)\.message\b|\(e as Error\)\.message|\.stderr\b|\.stdout\b|String\((?:e|err|error)\)/;
const SAFE = /redactSecrets|redactedErrorText|commandFailure/;

function files(p: string): string[] {
  if (statSync(p).isFile()) return [p];
  return readdirSync(p)
    .flatMap((f) => files(join(p, f)))
    .filter((f) => /\.(ts|tsx)$/.test(f));
}

const violations: string[] = [];
for (const root of ROOTS) {
  for (const file of files(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, "");
      if (/^\s*\*/.test(code) || !RAW.test(code) || SAFE.test(code)) return;
      if (ALLOWED.some((a) => a.file === file && line.includes(a.fragment))) return;
      violations.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
}

assert.deepEqual(
  violations,
  [],
  `Child-process error text used without redactSecrets/redactedErrorText:\n${violations.join("\n")}`,
);
console.log(
  "no-raw-child-errors\n  ✓ every child-process error in the runner goes through the redactor",
);
