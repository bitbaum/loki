// A runner-launched claude signs commits without a model name
// (agent-execution/claude-prep). orangecat#1601 carried "Claude Opus 5.5".
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "claude-prep-"));
process.env.HOME = home;

const settingsPath = path.join(home, ".claude", "settings.json");
const read = () => JSON.parse(fs.readFileSync(settingsPath, "utf-8"));

void (async () => {
  const { ensureClaudeReady, AGENT_ATTRIBUTION } =
    await import("../../src/lib/agent-execution/claude-prep");

  // Nothing set: the model-free attribution is written.
  ensureClaudeReady(path.join(home, "work"));
  assert.deepEqual(read().attribution, AGENT_ATTRIBUTION);
  assert.ok(!/opus|sonnet|haiku|fable|\d/i.test(AGENT_ATTRIBUTION.commit));
  assert.ok(read().permissions.allow.includes("Bash"));

  // A person's own choice is kept, including "none".
  fs.writeFileSync(settingsPath, JSON.stringify({ attribution: { commit: "", pr: "" } }));
  ensureClaudeReady(path.join(home, "work"));
  assert.deepEqual(read().attribution, { commit: "", pr: "" });
  fs.writeFileSync(settingsPath, JSON.stringify({ attribution: false }));
  ensureClaudeReady(path.join(home, "work"));
  assert.equal(read().attribution, false);

  // A file that cannot be parsed still holds the person's settings: it stays,
  // byte for byte. It used to be replaced by one with only Loki's own rules.
  const configPath = path.join(home, ".claude.json");
  const halfWritten = '{ "model": "opus", "hooks": { ';
  for (const file of [settingsPath, configPath]) {
    const before = fs.readFileSync(file, "utf-8");
    for (const broken of [halfWritten, "", "[]"]) {
      fs.writeFileSync(file, broken);
      ensureClaudeReady(path.join(home, "work"));
      assert.equal(fs.readFileSync(file, "utf-8"), broken);
    }
    fs.writeFileSync(file, before);
  }

  // A readable one keeps all else, its permissions and its place behind a link,
  // and nothing is left lying beside it.
  const real = path.join(home, "kept-elsewhere.json");
  fs.writeFileSync(real, JSON.stringify({ model: "x", permissions: { deny: ["Read(.env)"] } }));
  fs.chmodSync(real, 0o640);
  fs.rmSync(settingsPath);
  fs.symlinkSync(real, settingsPath);
  ensureClaudeReady(path.join(home, "work"));
  assert.equal(read().model, "x");
  assert.deepEqual(read().permissions.deny, ["Read(.env)"]);
  assert.ok(read().permissions.allow.includes("Bash"));
  assert.ok(fs.lstatSync(settingsPath).isSymbolicLink());
  assert.equal(fs.statSync(real).mode & 0o777, 0o640);
  assert.deepEqual(
    [...fs.readdirSync(home), ...fs.readdirSync(path.dirname(settingsPath))].filter((n) =>
      n.includes(".loki-"),
    ),
    [],
  );

  fs.rmSync(home, { recursive: true, force: true });
  console.log("✓ claude-prep-attribution");
})();
