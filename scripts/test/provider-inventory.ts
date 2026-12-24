import {
  PROVIDERS,
  WRONG_TOOL,
  answeredSince,
  authOf,
  maskSecrets,
  nextActionFor,
  probeIsDue,
  probeRetryMs,
  refusesUntilReset,
  sanitizeInventory,
  statusSaysSignedIn,
  usableAgents,
  versionBelongsTo,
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

check("cursor version with a date stamp is Cursor", versionBelongsTo("cursor", "2026.01.08"));
check(
  "cursor-agent that now prints Grok is a different tool",
  !versionBelongsTo("cursor", "grok 2.0.15 (unified) [unified]"),
);
check("a grok version is not treated as Cursor", !versionBelongsTo("cursor", "2.0.15"));
check(
  "claude naming itself still belongs to Claude",
  versionBelongsTo("claude", "2.1.0 (Claude Code)"),
);
check(
  "claude whose version names Grok is a different tool",
  !versionBelongsTo("claude", "grok 2.0.15"),
);

check(
  "cursor status JSON signed in",
  statusSaysSignedIn("cursor", '{"loggedIn":true,"email":"a@b.c"}', true) === true,
);
check(
  "cursor status words signed out",
  statusSaysSignedIn("cursor", "Not logged in", false) === false,
);
check(
  "claude auth status loggedIn false",
  statusSaysSignedIn("claude", '{"loggedIn":false}', false) === false,
);
check(
  "unreadable status falls back (null)",
  statusSaysSignedIn("gemini", "something else", true) === null,
);
check(
  "codex login status exit 0 is signed in",
  statusSaysSignedIn("codex", "Logged in using ChatGPT", true) === true,
);

const now = Date.parse("2026-12-21T18:41:00Z");
check("a missing probe is due", probeIsDue(null, now, false));
check(
  "a successful probe is not due again after 15 minutes",
  !probeIsDue({ ok: true, at: "2026-12-21T18:26:00Z", detail: "PONG" }, now, false),
);
check(
  "a failed probe is due again after a few minutes",
  probeIsDue({ ok: false, at: "2026-12-21T18:26:00Z", detail: "timeout", fails: 1 }, now, false),
);
check(
  "force re-probes a success older than a minute",
  probeIsDue({ ok: true, at: "2026-12-21T18:00:00Z", detail: "PONG" }, now, true),
);
// ── R100: no prompt is spent on what the tool already showed ────────────────
{
  const read = (used: number, readAt: string) => ({
    windows: [{ used, minutes: 300, resetsAt: "2026-12-21T20:00:00Z" }],
    readAt,
    source: "test",
  });
  const good = { ok: true, at: "2026-12-21T12:00:00Z", detail: "PONG" };
  const seen = answeredSince(good, read(0.4, "2026-12-21T18:30:00Z"), now);
  check("an answer in a session counts as the check", seen?.at === "2026-12-21T18:30:00Z");
  check("and the next prompt is not due", !probeIsDue(seen, now, false));
  check(
    "an older reading changes nothing",
    answeredSince(good, read(0.4, "2026-12-21T11:00:00Z"), now) === null,
  );
  const failed = { ok: false, at: "2026-12-21T12:00:00Z", detail: "timeout" };
  check(
    "a failed check is always repeated",
    answeredSince(failed, read(0.4, "2026-12-21T18:30:00Z"), now) === null,
  );
  const out = read(1, "2026-12-21T18:30:00Z");
  check("a used-up tool did not just prove it answers", answeredSince(good, out, now) === null);
  const refused = { ok: false, at: "2026-12-21T18:31:00Z", detail: "usage limit reached" };
  check("a refusal is not asked again before the reset", refusesUntilReset(refused, out, now));
  check(
    "after the reset it is",
    !refusesUntilReset(refused, out, Date.parse("2026-12-21T20:01:00Z")),
  );
  check("another failure is still retried", !refusesUntilReset(failed, out, now));
}
{
  const [entry] =
    sanitizeInventory([
      {
        id: "claude",
        label: "Claude Code",
        commands: { unknown: ["/usage", "rm -rf"], listed: true },
      },
    ]) ?? [];
  check(
    "what a version does not know arrives, and only command names do",
    entry?.commands?.listed === true && entry.commands.unknown.join() === "/usage",
  );
}
check("first retry is two minutes", probeRetryMs(1) === 2 * 60 * 1000);
check("retry backoff doubles", probeRetryMs(2) === 4 * 60 * 1000);
check("retry backoff caps at 30 minutes", probeRetryMs(10) === 30 * 60 * 1000);

check(
  "wrong binary is the next action",
  nextActionFor(
    spec("cursor"),
    {
      ...base,
      probe: { ok: false, at: "", detail: WRONG_TOOL },
    },
    "cloud",
  ) === WRONG_TOOL,
);
check("cursor registry asks its own status command", spec("cursor").statusArgs?.[0] === "status");

if (failures) {
  console.log(`${failures} PROVIDER INVENTORY TEST(S) FAILED`);
  process.exit(1);
}
