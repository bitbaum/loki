import {
  DIFFERENT_TOOL,
  PROVIDERS,
  PROBE_EVERY_MS,
  PROBE_RETRY_MS,
  authOf,
  binaryIdentity,
  maskSecrets,
  nextActionFor,
  parseCliSignIn,
  probeIsDue,
  probeRetryMs,
  sanitizeInventory,
  usableAgents,
  type ProviderInventoryEntry,
} from "../../src/lib/agents/provider-inventory";

let failures = 0;
function check(name: string, cond: boolean) {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failures += 1;
}

const ids = PROVIDERS.map((p) => p.id);
for (const id of [
  "claude",
  "codex",
  "cursor",
  "grok",
  "gemini",
  "opencode",
  "qwen-code",
  "kimi",
  "openrouter",
]) {
  check(`registry has ${id}`, ids.includes(id));
}
check("registry ids are unique", new Set(ids).size === ids.length);

const spec = (id: string) => PROVIDERS.find((p) => p.id === id)!;
check(
  "auth by key names the env, never the value",
  authOf(spec("grok"), { XAI_API_KEY: "xai-secret" }, "/nonexistent").via === "XAI_API_KEY",
);
check("no key, no login → none", authOf(spec("grok"), {}, "/nonexistent").auth === "none");

const base = { installed: true, auth: "key" as const, probe: null, healthy: false };
check(
  "weekly limit is reported even when auth is unknown",
  nextActionFor(
    spec("claude"),
    { ...base, auth: "none", probe: { ok: false, at: "", detail: "weekly limit reached" } },
    "cloud",
  )?.includes("quota") === true,
);
check(
  "cloud missing key says which key and where",
  nextActionFor(spec("grok"), { ...base, auth: "none" }, "cloud")!.includes("XAI_API_KEY"),
);
check(
  "not installed says how to install",
  nextActionFor(spec("gemini"), { ...base, installed: false }, "cloud")!.startsWith("install:"),
);
check(
  "healthy has no next action",
  nextActionFor(
    spec("gemini"),
    { ...base, probe: { ok: true, at: "", detail: "PONG" }, healthy: true },
    "cloud",
  ) === null,
);

const row = (id: string, over: Partial<ProviderInventoryEntry>): ProviderInventoryEntry => ({
  id,
  label: id,
  kind: "cli",
  installed: true,
  path: "/x",
  version: "1",
  auth: "key",
  authVia: "K",
  probe: null,
  healthy: false,
  nextAction: null,
  ...over,
});
const usable = usableAgents([
  row("claude", { probe: { ok: false, at: "", detail: "usage limit reached" } }),
  row("cursor", { auth: "none" }),
  row("gemini", { probe: { ok: true, at: "", detail: "PONG" } }),
  row("grok", { probe: { ok: false, at: "", detail: "invalid api key" } }),
  row("codex", {}),
  row("openrouter", { kind: "gateway" }),
]);
check(
  "quota-walled agent stays a failover candidate (quota is per-run evidence)",
  usable.includes("claude"),
);
check("agent with no credential is not usable", !usable.includes("cursor"));
check("probed-ok agent is usable", usable.includes("gemini"));
check("agent whose probe failed for a non-quota reason is not usable", !usable.includes("grok"));
check(
  "unprobed-but-credentialed agent is usable (unknown is not broken)",
  usable.includes("codex"),
);
check("gateways are never failover agents", !usable.includes("openrouter"));

check(
  "maskSecrets hides token-shaped strings",
  !maskSecrets("key sk-or-v1-abcdefghijklmnopqrstuvwxyz123456 bad").includes("abcdefghijklmnop"),
);
const clean = sanitizeInventory([
  { id: "evil" },
  { ...row("gemini", {}), version: "v sk-abcdefghijklmnopqrstuvwxyz0123" },
]);
check("sanitize drops unknown ids", clean?.length === 1);
check("sanitize masks secrets in free text", !clean![0].version!.includes("abcdefghijklmnop"));

check(
  "cursor --version alone does not name the tool",
  binaryIdentity("cursor", "2026.12.15-99da7c2", null) === "unknown",
);
check(
  "cursor help names Cursor even when an env var mentions grok",
  binaryIdentity(
    "cursor",
    "2026.12.15-99da7c2",
    "Usage: agent\nStart the Cursor Agent\n  GROK_BUILD_API_KEY or CURSOR_API_KEY",
  ) === "ok",
);
check(
  "a grok binary on the cursor-agent name is a different tool",
  binaryIdentity("cursor", "grok 1.0.100 (a43f92cc35ed) [stable]", null) === "different",
);
check(
  "claude version names Claude Code",
  binaryIdentity("claude", "2.1.353 (Claude Code)", null) === "ok",
);
check(
  "help that names nobody expected is a different tool",
  binaryIdentity("cursor", "1.0.0", "Usage: something-else") === "different",
);

check("cursor status logged in", parseCliSignIn("✓ Logged in as person@example.com") === "login");
check("cursor status signed out", parseCliSignIn("Not logged in") === "none");
check(
  "claude auth status reads loggedIn, never the email",
  parseCliSignIn('{\n  "loggedIn": true,\n  "email": "person@example.com"\n}') === "login",
);
check("claude auth status false is signed out", parseCliSignIn('{ "loggedIn": false }') === "none");
check("codex login status", parseCliSignIn("Logged in using ChatGPT") === "login");
check("unrecognised status falls back", parseCliSignIn("unexpected banner") === null);

check("first retry after a failure is two minutes", probeRetryMs(1) === PROBE_RETRY_MS);
check("second retry doubles", probeRetryMs(2) === PROBE_RETRY_MS * 2);
check("retry caps at 30 minutes", probeRetryMs(10) === 30 * 60 * 1000);

const failedAt = "2026-12-21T18:26:00.000Z";
const failedMs = Date.parse(failedAt);
check(
  "a failed probe is due again after the retry window, not after 6 h",
  probeIsDue(
    { ok: false, at: failedAt, detail: "did not answer", fails: 1 },
    failedMs + PROBE_RETRY_MS + 1,
    { intervalMs: PROBE_EVERY_MS },
  ) === true,
);
check(
  "a failed probe is not due again inside the retry window",
  probeIsDue({ ok: false, at: failedAt, detail: "did not answer", fails: 1 }, failedMs + 30_000, {
    intervalMs: PROBE_EVERY_MS,
  }) === false,
);
check(
  "a successful probe still waits the 6 h interval",
  probeIsDue({ ok: true, at: failedAt, detail: "PONG" }, failedMs + PROBE_RETRY_MS + 1, {
    intervalMs: PROBE_EVERY_MS,
  }) === false,
);
check(
  "a forced check ignores the interval",
  probeIsDue({ ok: true, at: failedAt, detail: "PONG" }, failedMs + 1000, {
    force: true,
    intervalMs: PROBE_EVERY_MS,
  }) === true,
);
check(
  "identity failure is the next action",
  nextActionFor(
    spec("cursor"),
    {
      ...base,
      probe: { ok: false, at: "", detail: DIFFERENT_TOOL },
    },
    "cloud",
  ) === DIFFERENT_TOOL,
);
check("cursor registry asks the CLI for status", spec("cursor").statusArgs?.join(" ") === "status");
check("claude registry asks auth status", spec("claude").statusArgs?.join(" ") === "auth status");
check("codex registry asks login status", spec("codex").statusArgs?.join(" ") === "login status");

if (failures) {
  console.log(`${failures} PROVIDER INVENTORY TEST(S) FAILED`);
  process.exit(1);
}
