// The flag registry (src/config/flags.ts, redesign PRD R1.1) lists every
// LOKI_* environment variable that code under src/ reads. This test reads the
// source and fails when the two disagree, in either direction.
// Run: npx tsx scripts/test/flags-registry.ts
//
// What counts as "code reads LOKI_X". Lines that are only a comment are
// ignored. A name counts when it appears in one of these forms:
//
//   1. Property read:   process.env.LOKI_X, env.LOKI_X, processEnv.LOKI_X
//                       (any identifier that ends in env or Env, with . or ?.)
//   2. Bracket read:    process.env["LOKI_X"], env['LOKI_X']
//   3. Destructuring:   const { LOKI_X } = process.env
//   4. Helper call:     envInt("LOKI_X", ...) and envValue("LOKI_X", ...),
//                       the two local helpers that index process.env by name
//                       (src/config/chat-models.ts, agent-execution/sandbox.ts).
//   5. Name constant:   const SOME_VAR = "LOKI_X" whose identifier is later
//                       used to index an environment: env[SOME_VAR].
//   6. Brand alias:     envAlias("X"), envAliasBool("X"), presentAliased("X")
//                       read LOKI_X (src/lib/brand-env.ts builds the name from
//                       a template). src/lib/auth/operator.ts has its own
//                       local reader with the same template, read("X").
//                       No other file may build a LOKI_ name from a template.
//   7. Chat chain:      freeChain("LOKI") in src/config/chat-models.ts makes
//                       @bitbaum/ai-kit derive LOKI_<VENDOR>_MODELS and
//                       LOKI_<VENDOR>_DAILY_TOKENS; the names are taken from
//                       the chain itself.
//
// A guard keeps the scanner honest: a whole string literal "LOKI_X" in code
// that none of the rules above explains fails the test, so a new helper or a
// new way of holding a name cannot slip past unnoticed.
//
// NEXT_PUBLIC_LOKI_* names are build-time public values and are not flags.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { CHAT_CHAIN } from "@/config/chat-models";
import { FLAGS, GUARDED_FLAGS, flagByName, flagState, type Flag } from "@/config/flags";

const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");
const REGISTRY_FILE = "src/config/flags.ts";

/** Helpers that take the full variable name as their first argument. */
const NAME_HELPERS = ["envInt", "envValue"];
/** Helpers that take the key without the LOKI_ prefix. */
const ALIAS_HELPERS = ["envAlias", "envAliasBool", "presentAliased"];
/** Files that build a LOKI_ name from a template, and their local reader. */
const TEMPLATE_FILES: Record<string, string | null> = {
  "src/lib/brand-env.ts": null,
  "src/lib/auth/operator.ts": "read",
};
const CHAIN_FILE = "src/config/chat-models.ts";

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** The file's text with comment-only lines blanked (line numbers kept). */
function codeOf(text: string): string {
  return text
    .split("\n")
    .map((line) => (/^\s*(\/\/|\/\*|\*)/.test(line) ? "" : line))
    .join("\n");
}

const NAME = "LOKI_[A-Z0-9_]+";
// process.env, or an identifier ending in env/Env (env, processEnv, deps.env).
const ACCESSOR = "(?<![A-Za-z0-9_$])(?:process\\.env|[A-Za-z_$][A-Za-z0-9_$]*[eE]nv|env)";

type Read = { name: string; file: string };
const reads: Read[] = [];
/** Whole "LOKI_X" string literals in code, to check each one is explained. */
const literals: Read[] = [];
const explainedLiterals = new Set<string>();
/** const IDENT = "LOKI_X" declarations, resolved after every file is read. */
const nameConstants: { ident: string; name: string; file: string }[] = [];
const indexedIdents = new Set<string>();
const templateFiles: string[] = [];
const chainFiles: string[] = [];

function all(re: RegExp, text: string): RegExpMatchArray[] {
  return [...text.matchAll(re)];
}

for (const full of sourceFiles(SRC)) {
  const file = relative(ROOT, full).split("\\").join("/");
  if (file === REGISTRY_FILE) continue;
  const code = codeOf(readFileSync(full, "utf8"));
  if (!code.includes("LOKI") && !code.includes("nv[") && !code.includes("Alias")) continue;

  // 1. Property read.
  for (const m of all(new RegExp(`${ACCESSOR}\\s*\\??\\.\\s*(${NAME})\\b`, "g"), code))
    reads.push({ name: m[1], file });

  // 2. Bracket read with a literal.
  for (const m of all(
    new RegExp(`${ACCESSOR}\\s*(?:\\?\\.)?\\[\\s*(["'\`])(${NAME})\\1\\s*\\]`, "g"),
    code,
  )) {
    reads.push({ name: m[2], file });
    explainedLiterals.add(`${file}:${m[2]}`);
  }

  // 3. Destructuring from an environment.
  for (const m of all(new RegExp(`\\{([^{}]*)\\}\\s*=\\s*${ACCESSOR}\\b`, "g"), code))
    for (const n of all(new RegExp(`\\b(${NAME})\\b`, "g"), m[1])) reads.push({ name: n[1], file });

  // 4. Helpers that take the full name.
  for (const m of all(
    new RegExp(`\\b(?:${NAME_HELPERS.join("|")})\\(\\s*(["'\`])(${NAME})\\1`, "g"),
    code,
  )) {
    reads.push({ name: m[2], file });
    explainedLiterals.add(`${file}:${m[2]}`);
  }

  // 5. Name constants, and every identifier used to index an environment.
  for (const m of all(
    new RegExp(`\\bconst\\s+([A-Za-z_$][A-Za-z0-9_$]*)\\s*=\\s*(["'\`])(${NAME})\\2`, "g"),
    code,
  ))
    nameConstants.push({ ident: m[1], name: m[3], file });
  for (const m of all(
    new RegExp(`${ACCESSOR}\\s*(?:\\?\\.)?\\[\\s*([A-Za-z_$][A-Za-z0-9_$]*)\\s*\\]`, "g"),
    code,
  ))
    indexedIdents.add(m[1]);

  // 6. Brand aliases.
  for (const m of all(
    new RegExp(`\\b(?:${ALIAS_HELPERS.join("|")})\\(\\s*(["'\`])([A-Z0-9_]+)\\1`, "g"),
    code,
  ))
    reads.push({ name: `LOKI_${m[2]}`, file });
  if (code.includes("`LOKI_${")) {
    templateFiles.push(file);
    const reader = TEMPLATE_FILES[file];
    if (reader)
      for (const m of all(
        new RegExp(`(?<![A-Za-z0-9_$.])${reader}\\(\\s*(["'\`])([A-Z0-9_]+)\\1`, "g"),
        code,
      ))
        reads.push({ name: `LOKI_${m[2]}`, file });
  }

  // 6b. The limits a person sets on Compute: each names the runner setting it
  // becomes (lib/machines/limits limitsEnv, applied by runner-limits).
  if (file === "src/lib/machines/limits.ts")
    for (const m of all(new RegExp(`\\benv:\\s*(["'])(${NAME})\\1`, "g"), code)) {
      reads.push({ name: m[2], file });
      explainedLiterals.add(`${file}:${m[2]}`);
    }

  // 6c. Read through the registry itself.
  for (const m of all(new RegExp(`\\bflagState\\(\\s*(["'])(${NAME})\\1`, "g"), code)) {
    reads.push({ name: m[2], file });
    explainedLiterals.add(`${file}:${m[2]}`);
  }

  // 7. The chat chain's derived names.
  if (/\bfreeChain\(\s*["'`]LOKI["'`]\s*\)/.test(code)) chainFiles.push(file);

  for (const m of all(new RegExp(`(["'\`])(${NAME})\\1`, "g"), code))
    literals.push({ name: m[2], file });
}

// 5, resolved: a name constant counts when its identifier indexes an environment.
for (const c of nameConstants) {
  if (!indexedIdents.has(c.ident)) continue;
  reads.push({ name: c.name, file: c.file });
  explainedLiterals.add(`${c.file}:${c.name}`);
}

// 6: only the known files may build a LOKI_ name from a template.
for (const file of templateFiles)
  assert.ok(
    file in TEMPLATE_FILES,
    `${file} builds a LOKI_ variable name from a template. Read it through envAlias (src/lib/brand-env.ts), or teach scripts/test/flags-registry.ts how this file reads names.`,
  );

// 7: the chain is declared in one file, and its names come from the chain.
assert.deepEqual(chainFiles, [CHAIN_FILE], `freeChain("LOKI") is expected only in ${CHAIN_FILE}`);
for (const provider of CHAT_CHAIN)
  for (const name of [provider.modelsEnv, provider.dailyTokensEnv])
    if (name?.startsWith("LOKI_")) reads.push({ name, file: CHAIN_FILE });

// The guard: no unexplained whole-string LOKI_ literal.
for (const lit of literals)
  assert.ok(
    explainedLiterals.has(`${lit.file}:${lit.name}`),
    `${lit.file} holds the string "${lit.name}" in a form this test does not understand. If it is an environment read, teach scripts/test/flags-registry.ts the new form; if not, do not keep a LOKI_ variable name in a bare string.`,
  );

assert.ok(reads.length > 0, "the scanner found no LOKI_ reads at all: it is broken");

// (a) Every name code reads is registered.
const registered = new Set<string>(FLAGS.map((flag) => flag.name));
for (const read of reads)
  assert.ok(
    registered.has(read.name),
    `${read.file} reads ${read.name}, which is not in the flag registry. Add it to ${REGISTRY_FILE}.`,
  );

// (b) Every registered name that is not planned is still read.
const readNames = new Set(reads.map((read) => read.name));
const flags: readonly Flag[] = FLAGS;
for (const flag of flags) {
  if (flag.plannedOnly) {
    assert.ok(
      !readNames.has(flag.name),
      `${flag.name} is marked plannedOnly, but code reads it now. Remove plannedOnly and write its entry from the code.`,
    );
    continue;
  }
  assert.ok(
    readNames.has(flag.name),
    `${flag.name} is in the flag registry, but nothing under src/ reads it any more. Remove it from ${REGISTRY_FILE}.`,
  );
}

// (c) Every entry is complete; names are unique and sorted.
const names = flags.map((flag) => flag.name);
assert.equal(new Set(names).size, names.length, "a flag name is registered twice");
assert.deepEqual(names, [...names].sort(), "the registry is kept sorted by name");
for (const flag of flags) {
  assert.match(flag.name, /^LOKI_[A-Z0-9_]+$/, `${flag.name}: not a LOKI_ name`);
  for (const field of ["owner", "default", "changes"] as const)
    assert.ok(flag[field].trim().length > 0, `${flag.name}: ${field} is empty`);
  assert.ok(["switch", "setting", "secret"].includes(flag.kind), `${flag.name}: kind`);
  assert.ok(["owner", "operator"].includes(flag.turnedOnBy), `${flag.name}: turnedOnBy`);
  assert.equal(
    flag.kind === "switch",
    flag.onWhen !== undefined,
    `${flag.name}: a switch says how it reads as on (onWhen), and only a switch does`,
  );
  assert.equal(
    flag.guarded === true,
    flag.turnedOnBy === "owner",
    `${flag.name}: guarded and turnedOnBy "owner" go together`,
  );
  // The writing rules for this file's text.
  for (const text of [flag.owner, flag.default, flag.changes]) {
    assert.ok(!text.includes("\u2014"), `${flag.name}: no em dashes`);
    assert.ok(!/\bengines?\b/i.test(text), `${flag.name}: say "AI tool", not "engine"`);
    assert.ok(!/your computer/i.test(text), `${flag.name}: name the machine, not "your computer"`);
  }
  assert.equal(flagByName(flag.name), flag);
}
assert.equal(flagByName("LOKI_NOT_A_FLAG"), undefined);
assert.throws(() => flagState("LOKI_NOT_A_FLAG", {}), /not in the flag registry/);

// (d) The PRD 12.3 switches: present, guarded, off by default, the owner's.
const GUARDED = [
  "LOKI_PAYMENTS_OPEN",
  "LOKI_SIGNUPS_OPEN",
  "LOKI_COMPUTE_SALES_OPEN",
  "LOKI_MARKETPLACE_OPEN",
];
for (const name of GUARDED) {
  const flag = flagByName(name);
  assert.ok(flag, `${name} is missing from the registry`);
  assert.equal(flag.kind, "switch", name);
  assert.equal(flag.guarded, true, `${name} is guarded`);
  assert.equal(flag.default, "off", `${name} is off by default`);
  assert.equal(flag.turnedOnBy, "owner", `${name} is turned on by the owner`);
}
assert.deepEqual(GUARDED_FLAGS.map((flag) => flag.name).sort(), [...GUARDED].sort());
// LOKI_COMPUTE_SALES_OPEN left this list when the price rules began to read
// it (lib/compute/pricing, redesign PRD R12.9); it stays guarded and off.
assert.equal(flagByName("LOKI_COMPUTE_SALES_OPEN")?.plannedOnly, undefined);
assert.equal(flagByName("LOKI_MARKETPLACE_OPEN")?.plannedOnly, undefined);
assert.equal(
  flagByName("LOKI_CONTEXT_PACKET")?.plannedOnly,
  undefined,
  "LOKI_CONTEXT_PACKET is read by the handoff",
);
assert.equal(flagByName("LOKI_CONTEXT_PACKET")?.default, "off");
assert.ok(flagByName("LOKI_AGENT_ENV"), "LOKI_AGENT_ENV is registered");

// (e) flagState: a guarded switch is off unless set exactly as its code reads it.
for (const name of GUARDED) {
  assert.deepEqual(flagState(name, {}), { name, kind: "switch", set: false, on: false });
  assert.equal(flagState(name, { [name]: "" }).on, false, `${name}="" is off`);
  assert.equal(flagState(name, { [name]: "" }).set, false, `${name}="" is not set`);
  assert.equal(flagState(name, { [name]: "0" }).on, false, `${name}=0 is off`);
  assert.equal(flagState(name, { [name]: "0" }).set, true);
  assert.equal(flagState(name, { [name]: "off" }).on, false, `${name}=off is off`);
  assert.equal(flagState(name, { [name]: "false" }).on, false, `${name}=false is off`);
}
// Each one opens only on the value its own code accepts.
assert.equal(flagState("LOKI_PAYMENTS_OPEN", { LOKI_PAYMENTS_OPEN: "1" }).on, true);
assert.equal(flagState("LOKI_PAYMENTS_OPEN", { LOKI_PAYMENTS_OPEN: " 1 " }).on, true);
assert.equal(flagState("LOKI_PAYMENTS_OPEN", { LOKI_PAYMENTS_OPEN: "true" }).on, false);
assert.equal(flagState("LOKI_SIGNUPS_OPEN", { LOKI_SIGNUPS_OPEN: "true" }).on, true);
assert.equal(flagState("LOKI_SIGNUPS_OPEN", { LOKI_SIGNUPS_OPEN: "1" }).on, false);
assert.equal(flagState("LOKI_SIGNUPS_OPEN", { LOKI_SIGNUPS_OPEN: "TRUE" }).on, false);

// Switches that are on unless switched off.
assert.equal(flagState("LOKI_TOOL_LOOP", {}).on, true);
// Signing an AI tool in: the route checks who asks; the switch only stops it.
assert.equal(flagState("LOKI_PROVIDER_LOGIN", {}).on, true);
assert.equal(flagState("LOKI_PROVIDER_LOGIN", { LOKI_PROVIDER_LOGIN: "on" }).on, true);
assert.equal(flagState("LOKI_PROVIDER_LOGIN", { LOKI_PROVIDER_LOGIN: " Off " }).on, false);
assert.equal(flagState("LOKI_TOOL_LOOP", { LOKI_TOOL_LOOP: "0" }).on, false);
assert.equal(flagState("LOKI_SHELL", { LOKI_SHELL: " OFF " }).on, false);
assert.equal(flagState("LOKI_SHELL", {}).on, true);
assert.equal(flagState("LOKI_AGENT_ENV", { LOKI_AGENT_ENV: "allowlist" }).on, true);
assert.equal(flagState("LOKI_AGENT_ENV", { LOKI_AGENT_ENV: "1" }).on, false);

// An aliased name resolves as src/lib/brand-env.ts does: APP_, then LOKI_; the retired COCKPIT_ name is read by nothing.
const legacy = "LOKI_ALLOW_LEGACY_DAEMON_TOKEN";
assert.equal(flagState(legacy, { APP_ALLOW_LEGACY_DAEMON_TOKEN: "1" }).on, true);
assert.equal(flagState(legacy, { COCKPIT_ALLOW_LEGACY_DAEMON_TOKEN: "1" }).on, false);
assert.equal(flagState(legacy, { APP_ALLOW_LEGACY_DAEMON_TOKEN: "0", [legacy]: "1" }).on, false);

// A secret, and a setting, expose whether they are set and nothing else.
const secrets = flags.filter((flag) => flag.kind === "secret");
assert.ok(secrets.length > 0, "the registry has secrets");
const SECRET_VALUE = "s3cr3t-value-that-must-not-appear";
for (const flag of secrets) {
  const state = flagState(flag.name, { [flag.name]: SECRET_VALUE });
  assert.deepEqual(Object.keys(state).sort(), ["kind", "name", "on", "set"]);
  assert.deepEqual(state, { name: flag.name, kind: "secret", set: true, on: null });
  assert.ok(!JSON.stringify(state).includes(SECRET_VALUE), `${flag.name}: the value leaked`);
  assert.equal(flagState(flag.name, {}).set, false);
}
for (const flag of flags.filter((f) => f.kind === "setting")) {
  const state = flagState(flag.name, { [flag.name]: SECRET_VALUE });
  assert.equal(state.on, null, `${flag.name}: a setting has no on/off`);
  assert.ok(!JSON.stringify(state).includes(SECRET_VALUE), `${flag.name}: the value leaked`);
}

console.log("flags-registry: ok");
