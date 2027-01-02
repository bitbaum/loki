/**
 * Gemini is Gemini CLI with the person's Google sign-in: never Antigravity in
 * its place, never an API key (G, 29 Dec 2026).
 *
 * Run: npx tsx scripts/test/gemini-command.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geminiAdapter } from "@/lib/agents/gemini";
import { launchToolsForMachine } from "@/lib/agents/launch-tool-state";
import { sanitizeInventory, type ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { PROVIDERS } from "@/lib/agents/provider-specs";

const spec = PROVIDERS.find((p) => p.id === "gemini")!;
assert.deepEqual(spec.bins, ["gemini"]);
assert.deepEqual(spec.keyEnvs, [], "a key is not a sign-in");

// A machine with only Antigravity has no Gemini to start.
const bin = mkdtempSync(join(tmpdir(), "loki-gemini-"));
const path = process.env.PATH;
try {
  process.env.PATH = bin;
  writeFileSync(join(bin, "agy"), "#!/bin/sh\n", { mode: 0o755 });
  assert.equal(geminiAdapter.detectAvailable().available, false);
  assert.throws(() => geminiAdapter.buildLaunchCommand({ dir: "/d" }), /not installed/);
  writeFileSync(join(bin, "gemini"), '#!/bin/sh\necho "--approval-mode"\n', { mode: 0o755 });
  const command = geminiAdapter.buildLaunchCommand({ dir: "/d", permission: "auto" });
  assert.match(command, /gemini --approval-mode=auto_edit$/);
  for (const key of ["GEMINI_API_KEY", "GOOGLE_API_KEY"])
    assert.match(command, new RegExp(`unset [^;]*${key}.*gemini`), `${key} reaches the session`);
} finally {
  process.env.PATH = path;
  rmSync(bin, { recursive: true, force: true });
}

// What a machine reports, and what New session says of it.
const reported = (over: Partial<ProviderInventoryEntry>) => {
  const inventory = sanitizeInventory([
    {
      id: "gemini",
      label: "Gemini CLI",
      kind: "cli",
      installed: true,
      path: "/usr/bin/gemini",
      version: "0.72.0",
      auth: "login",
      authVia: "~/.gemini/oauth_creds.json",
      probe: { ok: true, at: new Date().toISOString(), detail: "PONG" },
      healthy: true,
      nextAction: null,
      ...over,
    },
  ]);
  return launchToolsForMachine({ inventory, turnedOn: ["gemini"], machineOnline: true }).find(
    (t) => t.id === "gemini",
  )!;
};
assert.equal(reported({}).state, "ready");
assert.equal(reported({}).label, "Gemini");
assert.equal(reported({ path: "/home/g/.local/bin/agy" }).state, "not_installed");
assert.equal(reported({ auth: "key", authVia: "GEMINI_API_KEY" }).state, "not_signed_in");
assert.equal(reported({ authMode: "gemini-api-key" }).state, "not_signed_in");
const signedOut = reported({
  healthy: false,
  probe: {
    ok: false,
    at: new Date().toISOString(),
    // Gemini CLI 0.72's own words with no sign-in, 2 Jan 2027.
    detail: "Manual authorization is required but the current session is non-interactive",
  },
});
assert.equal(signedOut.state, "not_signed_in");
assert.match(signedOut.reason, /Sign in with Google/);
console.log("gemini-command: ok");
