/**
 * Provider sign-in panel: status words, locked rows, failover order, expiry
 * warning, login plans, no secret in any response. No vendor call is made.
 * Run: npx tsx scripts/test/provider-auth.ts
 */
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  CLAUDE_EXPIRY_WARN_DAYS,
  FAILOVER_ORDER,
  buildPanel,
  expiryWarning,
  loginPlan,
  parseLoginOutput,
  providerAuth,
} from "@/lib/agents/provider-auth";
import { readLoginExpiry, sanitizeInventory } from "@/lib/agents/provider-inventory";

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(c: boolean, m: string) {
  if (!c) throw new Error(m);
}
const read = (r: string) => readFileSync(join(process.cwd(), r), "utf8");
const SECRET = "sk-ant-oat01-FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE";

check("status words", () => {
  assert(providerAuth({ installed: false, auth: "none" }).state === "not_installed", "ni");
  assert(providerAuth({ installed: true, auth: "none" }).state === "signed_out", "out");
  assert(providerAuth({ installed: true, auth: "login" }).state === "signed_in", "in");
  const e = providerAuth({ installed: true, auth: "login", expiresAt: "2026-12-08T10:00:00Z" });
  assert(e.state === "expires" && e.expiresAt.startsWith("2026-12-08"), "expires");
  assert(providerAuth(null).state === "not_installed", "null");
});

check("failover order is Claude -> Codex -> Gemini, never Grok/Cursor", () => {
  assert(FAILOVER_ORDER.join(">") === "claude>codex>gemini", FAILOVER_ORDER.join());
});

check("rows: Claude, Codex, Gemini, Grok, Cursor; the last two locked with no sign-in", () => {
  const rows = buildPanel([]);
  assert(rows.map((r) => r.id).join() === "claude,codex,gemini,grok,cursor", "order");
  for (const id of ["grok", "cursor"]) {
    const r = rows.find((x) => x.id === id)!;
    assert(r.locked && !r.canSignIn && r.lockedNote === "Needs the owner's yes", id);
    assert(loginPlan(id) === null, `${id} has a login plan`);
  }
});

check("expiry warning N days before", () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  const soon = providerAuth({ installed: true, auth: "login", expiresAt: "2026-12-07T00:00:00Z" });
  const far = providerAuth({ installed: true, auth: "login", expiresAt: "2026-12-30T00:00:00Z" });
  assert(CLAUDE_EXPIRY_WARN_DAYS === 3, "constant");
  assert(expiryWarning(soon, now) && !expiryWarning(far, now), "window");
  assert(
    buildPanel(
      [
        {
          id: "claude",
          installed: true,
          auth: "login",
          expiresAt: "2026-12-07T00:00:00Z",
        } as never,
      ],
      now,
    )[0].warn,
    "row warn",
  );
});

check("login plans: codex device auth; gemini never sees keys or a project", () => {
  assert(loginPlan("codex")!.argv.join(" ") === "codex login --device-auth", "codex");
  const g = loginPlan("gemini")!;
  for (const k of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_CLOUD_PROJECT"])
    assert(g.unsetEnv.includes(k), k);
});

check("login output keeps only code and link", () => {
  const out = parseLoginOutput(
    `\x1b[1mOpen https://auth.openai.com/device and enter ABCD-12345\x1b[0m token=${SECRET}`,
  );
  assert(
    out.url === "https://auth.openai.com/device" && out.code === "ABCD-12345",
    JSON.stringify(out),
  );
  assert(!JSON.stringify(out).includes(SECRET), "secret leaked");
});

check("expiry is read from metadata; the token never leaves", () => {
  const home = mkdtempSync(join(tmpdir(), "pa-"));
  mkdirSync(join(home, ".claude"));
  writeFileSync(
    join(home, ".claude/.credentials.json"),
    JSON.stringify({
      claudeAiOauth: {
        accessToken: SECRET,
        refreshToken: SECRET,
        expiresAt: Date.parse("2026-12-08T00:00:00Z"),
      },
    }),
  );
  const exp = readLoginExpiry("claude", home);
  assert(exp === "2026-12-08T00:00:00.000Z", String(exp));
  const inv = sanitizeInventory([
    {
      id: "claude",
      label: "Claude Code",
      kind: "cli",
      installed: true,
      auth: "login",
      expiresAt: exp,
      authVia: "~/.claude/.credentials.json",
    },
  ]);
  const panel = buildPanel(inv);
  assert(!JSON.stringify([inv, panel]).includes(SECRET), "secret in response");
  assert(readLoginExpiry("claude", join(home, "none")) === null, "missing file");
});

check("routes are owner-only server side; login never starts a vendor call", () => {
  for (const f of [
    "src/app/api/control/providers/auth/route.ts",
    "src/app/api/control/providers/login/route.ts",
  ]) {
    const s = read(f);
    assert(
      /isFleetInfrastructureAllowed/.test(s) && /status: 403/.test(s) && /status: 401/.test(s),
      `${f} guard`,
    );
    assert(!/execFile|spawn|exec\(/.test(s), `${f} runs a process`);
  }
});

if (failures) {
  console.log(`\nprovider-auth: ${failures} failed`);
  process.exit(1);
}
console.log("\nprovider-auth: all passed");
