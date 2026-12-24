/**
 * Provider sign-in panel: status words, locked rows, failover order, expiry
 * warning, login plans, no secret in any response. No vendor call is made.
 * Run: npx tsx scripts/test/provider-auth.ts
 */
import { EventEmitter } from "node:events";
import { detectSessionWaiting } from "../../src/lib/agents/session-steering";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  CLAUDE_EXPIRY_WARN_DAYS,
  FAILOVER_ORDER,
  buildPanel,
  expiryWarning,
  loginPlan,
  panelSummary,
  parseLoginOutput,
  providerAuth,
} from "@/lib/agents/provider-auth";
import { startProviderLogin } from "@/lib/agents/provider-login-run";
import { developmentRows, providerChip, sessionProviderNeed } from "@/lib/agents/provider-chip";
import { PENDING_COMMAND_TYPES, FLEET_RUNNER_COMMAND_TYPES } from "@/lib/pending-command-contract";
import {
  readGeminiAuthMode,
  readLoginExpiry,
  sanitizeInventory,
} from "@/lib/agents/provider-inventory";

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

/** A probe whose CLI states when its sign-in ends, as Claude's does. */
const ends = (day: string) => ({
  probe: {
    ok: true,
    at: "2026-12-05T00:00:00Z",
    detail: `Warning: this sign-in ends between ${day} and later.`,
  },
});

check("status words", () => {
  assert(providerAuth({ installed: false, auth: "none" }).state === "not_installed", "ni");
  assert(providerAuth({ installed: true, auth: "none" }).state === "unknown", "unknown");
  assert(
    providerAuth({
      installed: true,
      auth: "none",
      probe: { ok: false, at: "", detail: "weekly limit reached" },
    }).state === "quota",
    "quota",
  );
  assert(
    providerAuth({
      installed: true,
      auth: "none",
      probe: { ok: false, at: "", detail: "authentication server timed out" },
    }).state === "error",
    "timeout",
  );
  assert(
    providerAuth({
      installed: true,
      auth: "none",
      probe: { ok: false, at: "", detail: "please sign in" },
    }).state === "signed_out",
    "verified sign-out",
  );
  assert(providerAuth({ installed: true, auth: "login" }).state === "signed_in", "in");
  const e = providerAuth({ installed: true, auth: "login", ...ends("2026-12-08") });
  assert(e.state === "expires" && e.expiresAt.startsWith("2026-12-08"), "expires");
  // The credential file's time is the access token's, renewed by the CLI
  // itself: alone it is never the sign-in's end (Machines walk, 7 Dec 2026).
  const token = providerAuth({ installed: true, auth: "login", expiresAt: "2026-12-07T16:53:00Z" });
  assert(token.state === "signed_in", "an access token's time is not an expiry");
  assert(providerAuth(null).state === "unknown", "null");
});

check("failover order is Claude -> Codex -> Gemini, never Grok/Cursor", () => {
  assert(FAILOVER_ORDER.join(">") === "claude>codex>gemini", FAILOVER_ORDER.join());
});

check("rows: every session tool; Grok and Cursor locked until turned on", () => {
  const rows = buildPanel([]);
  assert(rows.map((r) => r.id).join() === "claude,codex,cursor,gemini,grok", "order");
  for (const id of ["grok", "cursor"]) {
    const r = rows.find((x) => x.id === id)!;
    assert(r.locked && !r.canSignIn && r.lockedNote === "turn it on in Compute", id);
    assert(r.status.state === "off" && r.label_status === "off", `${id} reads a plain Off`);
  }
  assert(loginPlan("grok") === null, "grok has a login plan");
  // Cursor signs in by its link once the account turned it on (R105).
  assert(loginPlan("cursor")!.argv.join(" ") === "cursor-agent login", "cursor");
  assert(
    parseLoginOutput(
      "Open a browser and navigate to this link: https://cursor.com/loginDeepControl?challenge=x&mode=login\n",
    ).url === "https://cursor.com/loginDeepControl?challenge=x&mode=login",
    "cursor link",
  );
  assert(
    detectSessionWaiting("cursor", "Waiting for browser authentication...") === "sign_in",
    "a signed-out Cursor is said",
  );
  assert(detectSessionWaiting("cursor", "Editing login.tsx") === null, "work is not a sign-in");
});

check("expiry warning N days before", () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  const soon = providerAuth({ installed: true, auth: "login", ...ends("2026-12-07") });
  const far = providerAuth({ installed: true, auth: "login", ...ends("2026-12-30") });
  assert(CLAUDE_EXPIRY_WARN_DAYS === 3, "constant");
  assert(expiryWarning(soon, now) && !expiryWarning(far, now), "window");
  assert(
    buildPanel(
      [
        {
          id: "claude",
          installed: true,
          auth: "login",
          ...ends("2026-12-07"),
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

const fakeChild = (chunks: string[]) => {
  const out = new EventEmitter();
  const err = new EventEmitter();
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  child.stdout = out;
  child.stderr = err;
  child.kill = () => {};
  setTimeout(() => chunks.forEach((c) => out.emit("data", Buffer.from(c))), 5);
  return child;
};

async function checkAsync(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}

check("provider_login is a runner command; the runner leg is gated", () => {
  assert((PENDING_COMMAND_TYPES as readonly string[]).includes("provider_login"), "pending");
  assert((FLEET_RUNNER_COMMAND_TYPES as readonly string[]).includes("provider_login"), "fleet");
  assert((PENDING_COMMAND_TYPES as readonly string[]).includes("provider_check"), "check pending");
  assert(
    (FLEET_RUNNER_COMMAND_TYPES as readonly string[]).includes("provider_check"),
    "check fleet",
  );
  const login = read("src/app/api/control/providers/login/route.ts");
  assert(/flagState\("LOKI_PROVIDER_LOGIN"\)\.on/.test(login), "the switch is the registry's");
  // The switch opens nothing: who asks is checked before it is even read.
  const at = (words: string) => {
    const i = login.indexOf(words);
    assert(i > 0, `${words} is gone`);
    return i;
  };
  assert(at('{ error: "unauthorized" }') < at("isFleetInfrastructureAllowed(userId)"), "signed in");
  assert(at("isFleetInfrastructureAllowed(userId)") < at('flagState("LOKI_PROVIDER'), "operator");
  assert(at('flagState("LOKI_PROVIDER') < at("await enqueuePendingCommand("), "then the start");
  assert(
    /'claude', 'codex', 'gemini'/.test(read("desktop/src/main/command-validator.ts")),
    "validator",
  );
});

check(
  "prod facts: codex not installed gets an install-then-login button; gemini off PATH has none; api-key is refused",
  () => {
    const inv = [
      { id: "codex", installed: false, auth: "none" },
      { id: "gemini", installed: false, auth: "login", authMode: "gemini-api-key" },
      { id: "claude", installed: true, auth: "login", ...ends("2026-12-09") },
    ] as never;
    const rows = buildPanel(inv, Date.parse("2026-12-07T00:00:00Z"));
    const by = (id: string) => rows.find((r) => r.id === id)!;
    assert(by("codex").status.state === "not_installed" && by("codex").canSignIn, "codex button");
    assert(
      loginPlan("codex")!.install?.join(" ").includes("@openai/codex") === true,
      "install step",
    );
    assert(
      by("gemini").note === "API-key mode is refused; sign in with Google OAuth" &&
        !by("gemini").canSignIn,
      "gemini api-key",
    );
    const off = buildPanel([{ id: "gemini", installed: false, auth: "none" }] as never).find(
      (r) => r.id === "gemini",
    )!;
    assert(off.note === "needs owner approval" && !off.canSignIn, "gemini absent");
    // Parked aside on the machine (gemini.disabled-…): "off", not "not installed".
    const parked = buildPanel([
      { id: "gemini", installed: false, auth: "none", disabled: true },
    ] as never).find((r) => r.id === "gemini")!;
    assert(
      parked.status.state === "off" && parked.label_status === "off" && !parked.canSignIn,
      "gemini parked reads off",
    );
    assert(parked.note === "needs owner approval", "gemini parked note");
    // Signed in means no Sign in button; signed out has one.
    const far = buildPanel(
      [
        { id: "claude", installed: true, auth: "login", expiresAt: "2027-01-30T00:00:00Z" },
      ] as never,
      Date.parse("2026-12-07T00:00:00Z"),
    )[0]!;
    assert(
      !far.canSignIn && far.action === undefined && far.tone === "positive",
      "signed in: no button",
    );
    const out = buildPanel([
      {
        id: "claude",
        installed: true,
        auth: "none",
        probe: { ok: false, at: "", detail: "please sign in" },
      },
    ] as never)[0]!;
    assert(out.canSignIn && out.action === "Sign in", "signed out: button");
    assert(by("claude").action === "Sign in again", "expiring soon: sign in again");
    // No row, note or summary names a person.
    const words = JSON.stringify([rows, parked, panelSummary(rows)]);
    assert(!/G's|G’s|\bG\b/.test(words), `a person is named: ${words}`);
    assert(
      panelSummary(rows).tone === "warning" && /Claude signed in/.test(panelSummary(rows).label),
      panelSummary(rows).label,
    );
    assert(
      by("claude").warn && by("claude").label_status === "expires 2026-12-09",
      "claude warns with the date",
    );
    assert(by("grok").locked && by("cursor").locked, "locked");
    const home = mkdtempSync(join(tmpdir(), "gm-"));
    mkdirSync(join(home, ".gemini"));
    writeFileSync(
      join(home, ".gemini/settings.json"),
      JSON.stringify({ security: { auth: { selectedType: "gemini-api-key" } }, apiKey: SECRET }),
    );
    const mode = readGeminiAuthMode(home);
    assert(
      mode === "gemini-api-key" &&
        !JSON.stringify(
          sanitizeInventory([{ id: "gemini", label: "g", kind: "cli", authMode: mode }]),
        ).includes(SECRET),
      "auth mode only",
    );
  },
);

async function loginTests() {
  await checkAsync(
    "gemini in api-key mode refuses to start; codex installs first when missing",
    async () => {
      const g = await startProviderLogin("gemini", {
        resolveBin: () => "/fake/gemini",
        geminiAuthMode: () => "gemini-api-key",
      });
      assert(!g.ok && /API-key mode is refused/.test(g.error), JSON.stringify(g));
      let installed = false;
      let calls = 0;
      const r = await startProviderLogin("codex", {
        resolveBin: () => (installed ? "/fake/codex" : null),
        installFn: async (argv) => {
          installed = argv.join(" ").includes("@openai/codex");
          return installed;
        },
        spawnFn: () => {
          calls++;
          return fakeChild(["https://auth.openai.com/d ABCD-12345\n"]);
        },
      });
      assert(installed && calls === 1 && r.ok, JSON.stringify(r));
    },
  );
  await checkAsync("fake codex: only code + link come back; key env removed", async () => {
    let seenEnv: NodeJS.ProcessEnv = {};
    let seenArgs: string[] = [];
    const r = await startProviderLogin("codex", {
      resolveBin: () => "/fake/codex",
      env: { OPENAI_API_KEY: SECRET, CODEX_API_KEY: SECRET, PATH: "/bin" },
      spawnFn: (_b, args, o) => {
        seenEnv = o.env;
        seenArgs = args;
        return fakeChild([
          `Visit https://auth.openai.com/codex/device\nAPI token ${SECRET}\n`,
          "Enter code ABCD-12345\n",
        ]);
      },
    });
    assert(
      r.ok && r.url === "https://auth.openai.com/codex/device" && r.code === "ABCD-12345",
      JSON.stringify(r),
    );
    assert(!JSON.stringify(r).includes(SECRET), "secret in result");
    assert(seenArgs.join(" ") === "login --device-auth", seenArgs.join(" "));
    assert(!seenEnv.OPENAI_API_KEY && !seenEnv.CODEX_API_KEY, "key env reached the child");
  });
  await checkAsync("fake gemini: keys and project unset", async () => {
    let env: NodeJS.ProcessEnv = {};
    const r = await startProviderLogin("gemini", {
      resolveBin: () => "/fake/gemini",
      env: {
        GEMINI_API_KEY: SECRET,
        GOOGLE_API_KEY: SECRET,
        GOOGLE_CLOUD_PROJECT: "p",
        PATH: "/bin",
      },
      spawnFn: (_b, _a, o) => {
        env = o.env;
        return fakeChild(["Open https://accounts.google.com/o/oauth2/auth?x=1\n"]);
      },
    });
    assert(r.ok, JSON.stringify(r));
    assert(
      !env.GEMINI_API_KEY && !env.GOOGLE_API_KEY && !env.GOOGLE_CLOUD_PROJECT,
      "env reached child",
    );
  });
  await checkAsync("locked, not installed, and silent CLIs fail honestly", async () => {
    const g = await startProviderLogin("grok", { resolveBin: () => "/x" });
    assert(!g.ok, "grok started");
    const n = await startProviderLogin("claude", { resolveBin: () => null });
    assert(!n.ok && /Not installed/.test(n.error), "not installed");
    const s = await startProviderLogin("claude", {
      resolveBin: () => "/fake/claude",
      waitMs: 50,
      spawnFn: () => fakeChild([`only a token ${SECRET}`]),
    });
    assert(!s.ok && !JSON.stringify(s).includes(SECRET), "silent");
  });
}

{
  const now = Date.parse("2026-12-05T00:00:00Z");
  const soon = new Date(now + 86_400_000).toISOString();
  const later = new Date(now + 30 * 86_400_000).toISOString();
  const inv = (claude: object, codex: object) =>
    [
      { id: "claude", installed: true, ...claude },
      { id: "codex", installed: true, ...codex },
      { id: "grok", installed: true, auth: "oauth" },
    ] as unknown as Parameters<typeof buildPanel>[0];
  check("chip: the sheet lists only development providers, never Grok or Cursor", () => {
    const ids = developmentRows(buildPanel(inv({ auth: "oauth" }, { auth: "none" }), now)).map(
      (r) => r.id,
    );
    assert(JSON.stringify(ids) === '["claude","codex","gemini"]', ids.join(","));
  });
  check("chip: Claude signed in, Codex signed out → Ready, no banner for a Claude session", () => {
    const rows = buildPanel(
      inv({ auth: "oauth", ...ends(later.slice(0, 10)) }, { auth: "none" }),
      now,
    );
    assert(providerChip(rows).word === "Ready", providerChip(rows).word);
    assert(sessionProviderNeed(rows, "claude") === null, "banner shown");
    assert(sessionProviderNeed(rows, null) === null, "banner without a session");
  });
  check("chip: a Codex session with Codex signed out gets the one banner", () => {
    const rows = buildPanel(
      inv(
        { auth: "oauth" },
        { auth: "none", probe: { ok: false, at: "", detail: "please sign in" } },
      ),
      now,
    );
    const need = sessionProviderNeed(rows, "codex");
    assert(need?.action === "Sign in" && /Codex/.test(need.line), JSON.stringify(need));
  });
  check("chip: Claude about to expire → Expiring, banner says Sign in again", () => {
    const rows = buildPanel(
      inv({ auth: "oauth", ...ends(soon.slice(0, 10)) }, { auth: "none" }),
      now,
    );
    assert(providerChip(rows).word === "Expiring", providerChip(rows).word);
    const need = sessionProviderNeed(rows, "claude", now);
    assert(need?.action === "Sign in again", "action");
    assert(need?.line === "Claude's sign-in ends tomorrow.", need?.line ?? "no line");
  });
  check("chip: nothing signed in → Sign in", () => {
    const rows = buildPanel(inv({ auth: "none" }, { auth: "none" }), now);
    assert(providerChip(rows).word === "Sign in", providerChip(rows).word);
    assert(sessionProviderNeed(rows, "grok") === null, "grok banner");
  });
}

loginTests().then(() => {
  if (failures) {
    console.log(`\nprovider-auth: ${failures} failed`);
    process.exit(1);
  }
  console.log("\nprovider-auth: all passed");
});
