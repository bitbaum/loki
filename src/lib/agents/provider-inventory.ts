/**
 * Provider inventory — what each runner can actually build with, measured.
 *
 * ONE table. Adding a coding CLI or a model gateway is one entry here: the
 * runner probes every entry on its heartbeat and reports, per provider,
 *   installed (path + version; version must still be this tool) · auth (key/env,
 *   else the CLI's own status command, else a login file — never the value) ·
 *   last probe (a real one-line prompt: every 6h when it answered, sooner with
 *   backoff when it failed) · healthy (true ONLY after a real probe answered) ·
 *   the exact next action.
 * "Check AI tools now" asks the runner for a forced re-probe of every tool.
 *
 * Failover (#1367) reads `usableAgents()` from this instead of "is it on
 * PATH": an agent with no credential at all is not somewhere to fail over to.
 */
import { parseClaudeModelAliases } from "./claude-models";
import { findAdapter } from "./index";
import { hermesAdapter } from "./hermes";
import { isModelId } from "./model-catalog";
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";

export type ProviderKind = "cli" | "gateway";

export type ProviderSpec = {
  /** Loki agent id where one exists (failover candidates), else a provider id. */
  id: string;
  label: string;
  kind: ProviderKind;
  /** Binaries to look for, first found wins. Gateways have none. */
  bins: string[];
  versionArgs?: string[];
  /** Env vars that each authenticate it on their own (any one is enough). */
  keyEnvs: string[];
  /** Files under $HOME whose presence means a logged-in CLI. Fallback only:
   *  used when the CLI has no status command, or that command did not answer. */
  loginFiles: string[];
  /** The CLI's own sign-in check, when it has one (`cursor-agent status`). */
  statusArgs?: string[];
  /** A one-line non-interactive prompt that must print PONG. */
  probe?: (bin: string) => string[];
  /** Model gateways this CLI can front (informational). */
  fronts?: string[];
  install: string;
};

const PONG = "Reply with exactly: PONG";

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    id: "claude",
    label: "Claude Code",
    kind: "cli",
    bins: ["claude"],
    versionArgs: ["--version"],
    keyEnvs: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"],
    loginFiles: [".claude/.credentials.json"],
    statusArgs: ["auth", "status"],
    probe: () => ["-p", PONG],
    install: "npm i -g @anthropic-ai/claude-code",
  },
  {
    id: "codex",
    label: "Codex",
    kind: "cli",
    bins: ["codex"],
    versionArgs: ["--version"],
    keyEnvs: ["OPENAI_API_KEY", "CODEX_API_KEY"],
    loginFiles: [".codex/auth.json"],
    statusArgs: ["login", "status"],
    probe: () => ["exec", "--skip-git-repo-check", PONG],
    install: "npm i -g @openai/codex",
  },
  {
    id: "cursor",
    label: "Cursor",
    kind: "cli",
    bins: ["cursor-agent", "agent"],
    versionArgs: ["--version"],
    keyEnvs: ["CURSOR_API_KEY"],
    loginFiles: [".config/cursor/auth.json", ".cursor/cli-config.json"],
    statusArgs: ["status"],
    probe: () => ["-p", "--trust", "--output-format", "text", PONG],
    install: "curl https://cursor.com/install -fsS | bash",
  },
  {
    id: "grok",
    label: "Grok",
    kind: "cli",
    bins: ["grok"],
    versionArgs: ["--version"],
    keyEnvs: ["XAI_API_KEY", "GROK_DEPLOYMENT_KEY"],
    loginFiles: [".grok/auth.json"],
    statusArgs: ["whoami"],
    probe: () => ["-p", PONG],
    install: "curl -fsSL https://x.ai/cli/install.sh | bash",
  },
  {
    id: "gemini",
    label: "Antigravity",
    kind: "cli",
    bins: ["gemini"],
    versionArgs: ["--version"],
    keyEnvs: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    loginFiles: [".gemini/oauth_creds.json"],
    probe: () => ["--skip-trust", "-p", PONG],
    install: "npm i -g @google/gemini-cli",
  },
  {
    id: "opencode",
    label: "opencode",
    kind: "cli",
    bins: ["opencode"],
    versionArgs: ["--version"],
    keyEnvs: [
      "OPENROUTER_API_KEY",
      "ANTHROPIC_API_KEY",
      "OPENAI_API_KEY",
      "DEEPSEEK_API_KEY",
      "MOONSHOT_API_KEY",
      "DASHSCOPE_API_KEY",
      "MISTRAL_API_KEY",
      "MINIMAX_API_KEY",
    ],
    loginFiles: [".local/share/opencode/auth.json"],
    probe: () => ["run", PONG],
    fronts: ["OpenRouter", "Qwen", "Kimi", "Mistral", "MiniMax", "DeepSeek"],
    install: "npm i -g opencode-ai",
  },
  {
    id: "qwen-code",
    label: "Qwen Code",
    kind: "cli",
    bins: ["qwen"],
    versionArgs: ["--version"],
    keyEnvs: ["DASHSCOPE_API_KEY", "QWEN_API_KEY", "OPENAI_API_KEY"],
    loginFiles: [".qwen/oauth_creds.json"],
    probe: () => ["-p", PONG],
    install: "npm i -g @qwen-code/qwen-code",
  },
  {
    id: "kimi",
    label: "Kimi CLI",
    kind: "cli",
    bins: ["kimi"],
    versionArgs: ["--version"],
    keyEnvs: ["MOONSHOT_API_KEY", "KIMI_API_KEY"],
    loginFiles: [".kimi/credentials/kimi-code.json"],
    probe: () => ["--print", "-c", PONG],
    install: "uv tool install kimi-cli",
  },
  {
    id: "hermes",
    label: "Hermes",
    kind: "cli",
    bins: ["hermes"],
    versionArgs: ["--version"],
    keyEnvs: ["NOUS_API_KEY", "OPENROUTER_API_KEY"],
    loginFiles: [".hermes/auth.json"],
    install: "curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "gateway",
    bins: [],
    keyEnvs: ["OPENROUTER_API_KEY"],
    loginFiles: [],
    fronts: ["Qwen", "Kimi", "Mistral", "MiniMax", "DeepSeek"],
    install: "add OPENROUTER_API_KEY (used through opencode)",
  },
];

export type AuthState = "key" | "login" | "none";

export type ProviderInventoryEntry = {
  id: string;
  label: string;
  kind: ProviderKind;
  installed: boolean;
  path: string | null;
  version: string | null;
  auth: AuthState;
  /** Name of the env var or file that authenticates it — never its value. */
  authVia: string | null;
  /** When the login expires (ISO), read from the credential's metadata only. */
  expiresAt?: string | null;
  /** Gemini only: the CLI's selected auth type (an enum word from settings.json, never a key). */
  authMode?: string | null;
  probe: { ok: boolean; at: string; detail: string } | null;
  /** True only when a real probe answered within PROBE_FRESH_MS. */
  healthy: boolean;
  nextAction: string | null;
  /**
   * The CLI is on this machine but switched off on purpose: its binary was
   * renamed aside (`gemini.disabled-2026-12-01-…`). Not "not installed" — it
   * is there, and switching it on is the owner's decision.
   */
  disabled?: boolean;
  /** The model aliases this CLI can be started with, most capable first,
   *  read from the CLI's own help (Claude: lib/agents/claude-models). */
  models?: string[];
  modelDefault?: string | null;
};

export const PROBE_EVERY_MS = 6 * 60 * 60 * 1000;
export function providerProbeIntervalMs(
  env: Record<string, string | undefined> = process.env,
): number {
  const seconds = Number(env.LOKI_PROVIDER_PROBE_INTERVAL_SECONDS);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : PROBE_EVERY_MS;
}
export const PROBE_FRESH_MS = 24 * 60 * 60 * 1000;
/** First retry after a failed or unanswered probe. Doubles up to the cap. */
export const PROBE_RETRY_MS = 2 * 60 * 1000;
export const PROBE_RETRY_CAP_MS = 30 * 60 * 1000;
export const WRONG_TOOL = "command now runs a different tool";

export function probeRetryMs(fails: number): number {
  const n = Math.max(1, Math.floor(fails) || 1);
  return Math.min(PROBE_RETRY_CAP_MS, PROBE_RETRY_MS * 2 ** (n - 1));
}

type ProbeRecord = { ok: boolean; at: string; detail: string; fails?: number };

/** Whether this provider should run a real prompt now. */
export function probeIsDue(
  prev: ProbeRecord | null | undefined,
  now: number,
  force: boolean,
  intervalMs = providerProbeIntervalMs(),
): boolean {
  if (force) return true;
  if (!prev) return true;
  const age = now - Date.parse(prev.at);
  if (!Number.isFinite(age)) return true;
  if (prev.ok) return age > intervalMs;
  return age > probeRetryMs(prev.fails && prev.fails > 0 ? prev.fails : 1);
}

/**
 * True when `--version` output still looks like this tool. Cursor's CLI prints
 * a date (`2026.01.08`); a swap onto Grok Build prints `grok` or `[unified]`.
 * Other tools fail only when the output names a different known tool, so a
 * bare version number is not treated as a swap.
 */
export function versionBelongsTo(id: string, versionOut: string): boolean {
  const text = versionOut.trim();
  if (!text) return true;
  const named: Array<[string, RegExp]> = [
    ["grok", /\bgrok\b|\[unified\]/i],
    ["claude", /\bclaude\b/i],
    ["codex", /\bcodex\b/i],
    ["gemini", /\bgemini\b|\bantigravity\b/i],
    ["opencode", /\bopencode\b/i],
    ["qwen-code", /\bqwen\b/i],
    ["kimi", /\bkimi\b/i],
    ["hermes", /\bhermes\b/i],
    ["cursor", /\bcursor(?:-agent)?\b/i],
  ];
  if (id === "cursor") {
    if (/\bgrok\b|\[unified\]|\bclaude\b|\bcodex\b|\bgemini\b/i.test(text)) return false;
    return /\d{4}\.\d{2}\.\d{2}|\bcursor(?:-agent)?\b/i.test(text);
  }
  for (const [other, re] of named) {
    if (other !== id && re.test(text)) return false;
  }
  if (
    id !== "cursor" &&
    /\d{4}\.\d{2}\.\d{2}/.test(text) &&
    !named.find(([n]) => n === id)?.[1].test(text)
  )
    return false;
  return true;
}

/**
 * What the CLI's own status command said. `true`/`false` when the answer is
 * clear; `null` when it could not be read, so the caller falls back to files.
 * Never returns account names or tokens — only the boolean.
 */
export function statusSaysSignedIn(id: string, out: string, ok: boolean): boolean | null {
  const text = out.trim();
  const jsonStart = text.indexOf("{");
  const jsonEnd = text.lastIndexOf("}");
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    try {
      const j = JSON.parse(text.slice(jsonStart, jsonEnd + 1)) as {
        loggedIn?: unknown;
        isAuthenticated?: unknown;
        authenticated?: unknown;
        status?: unknown;
      };
      if (typeof j.loggedIn === "boolean") return j.loggedIn;
      if (typeof j.isAuthenticated === "boolean") return j.isAuthenticated;
      if (typeof j.authenticated === "boolean") return j.authenticated;
      if (j.status === "unauthenticated" || j.status === "logged_out") return false;
      if (j.status === "authenticated" || j.status === "logged_in") return true;
    } catch {
      /* not JSON — read the words */
    }
  }
  if (
    /not (?:logged|signed) in|logged out|unauthenticated|please (?:log|sign) in|no (?:login|account)/i.test(
      text,
    )
  )
    return false;
  if (id === "codex") {
    if (ok) return true;
    if (/not logged in|login required/i.test(text) || !ok) return text ? false : null;
  }
  if (/(?:logged|signed) in|authenticated as|login successful/i.test(text)) return true;
  if (id === "claude" && ok && /"loggedIn"\s*:\s*true/.test(text)) return true;
  if (id === "claude" && /"loggedIn"\s*:\s*false/.test(text)) return false;
  return null;
}

const HOME = os.homedir();

function nvmBins(): string[] {
  const d = path.join(HOME, ".nvm", "versions", "node");
  try {
    return fs.readdirSync(d).map((v) => path.join(d, v, "bin"));
  } catch {
    return [];
  }
}

function binDirs(): string[] {
  return [
    ...(process.env.PATH ?? "").split(":"),
    path.join(HOME, ".local/bin"),
    path.join(HOME, ".npm-global/bin"),
    path.join(HOME, ".opencode/bin"),
    "/usr/local/bin",
    "/usr/bin",
    "/opt/homebrew/bin",
    // nvm installs (the builder's Codex lives here, off the unit's PATH;
    // launches reach it through ~/.bashrc).
    ...nvmBins(),
  ].filter(Boolean);
}

export function findBin(bins: string[]): string | null {
  const dirs = binDirs();
  for (const b of bins)
    for (const d of dirs) {
      const p = path.join(d, b);
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      } catch {
        /* next */
      }
    }
  return null;
}

/**
 * True when one of `bins` sits in a bin folder under a "switched off" name:
 * `<bin>.disabled`, `<bin>.disabled-<anything>`, `<bin>.off`. Only the file's
 * name is read. A CLI parked this way used to read "not installed", which
 * sent the owner looking for an install that was already there.
 */
export function findDisabledBin(bins: string[], dirs: string[] = binDirs()): boolean {
  for (const d of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(d);
    } catch {
      continue;
    }
    if (names.some((n) => bins.some((b) => n.startsWith(`${b}.disabled`) || n === `${b}.off`)))
      return true;
  }
  return false;
}

/** `claude --help`, read once per CLI version, for the model list. */
const modelsByVersion = new Map<string, string[]>();
async function claudeModels(bin: string, version: string | null): Promise<string[] | undefined> {
  const key = `${bin}@${version ?? "?"}`;
  const known = modelsByVersion.get(key);
  if (known) return known;
  const help = await run(bin, ["--help"], 8000);
  const models = help.ok ? parseClaudeModelAliases(help.out) : [];
  if (!models.length) return undefined;
  modelsByVersion.set(key, models);
  return models;
}

function run(
  bin: string,
  args: string[],
  timeoutMs: number,
): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    // stdin closed: an open pipe made Claude wait, warn and fail the probe.
    const child = execFile(
      bin,
      args,
      {
        timeout: timeoutMs,
        cwd: os.tmpdir(),
        env: { ...process.env, PATH: `${path.dirname(bin)}:${process.env.PATH ?? ""}` },
        maxBuffer: 1 << 20,
      },
      (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout ?? ""}${stderr ?? ""}` }),
    );
    child.stdin?.end();
  });
}

/** Strip anything token-shaped before it can leave the machine. */
export function maskSecrets(s: string): string {
  return s
    .replace(/[A-Za-z0-9_\-]{24,}/g, "<masked>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function authOf(
  spec: ProviderSpec,
  env: NodeJS.ProcessEnv = process.env,
  home = HOME,
): { auth: AuthState; via: string | null } {
  const key = spec.keyEnvs.find((k) => (env[k] ?? "").trim().length > 0);
  if (key) return { auth: "key", via: key };
  const file = spec.loginFiles.find((f) => fs.existsSync(path.join(home, f)));
  if (file) return { auth: "login", via: `~/${file}` };
  return { auth: "none", via: null };
}

/**
 * Sign-in as the CLI itself reports it. A key in the environment still wins.
 * The status command is asked first; login-file existence is the fallback
 * when there is no command, or it did not give a clear answer.
 */
export async function resolveAuth(
  spec: ProviderSpec,
  bin: string | null,
  env: NodeJS.ProcessEnv = process.env,
  home = HOME,
): Promise<{ auth: AuthState; via: string | null }> {
  const key = spec.keyEnvs.find((k) => (env[k] ?? "").trim().length > 0);
  if (key) return { auth: "key", via: key };
  if (bin && spec.statusArgs?.length) {
    const r = await run(bin, spec.statusArgs, 15_000);
    const said = statusSaysSignedIn(spec.id, r.out, r.ok);
    if (said === true)
      return { auth: "login", via: `${spec.bins[0] ?? spec.id} ${spec.statusArgs.join(" ")}` };
    if (said === false) return { auth: "none", via: null };
  }
  return authOf(spec, env, home);
}

/**
 * Expiry of a login, from the credential's metadata field only. Reads the
 * file, returns one ISO date or null; the content never leaves this function.
 */
type CredMeta = { claudeAiOauth?: { expiresAt?: unknown }; expiry_date?: unknown };
export function readLoginExpiry(id: string, home = HOME): string | null {
  const spec: Record<string, { file: string; pick: (j: CredMeta) => unknown }> = {
    claude: { file: ".claude/.credentials.json", pick: (j) => j?.claudeAiOauth?.expiresAt },
    gemini: { file: ".gemini/oauth_creds.json", pick: (j) => j?.expiry_date },
  };
  const s = spec[id];
  if (!s) return null;
  try {
    const v = s.pick(JSON.parse(fs.readFileSync(path.join(home, s.file), "utf8")));
    const t = typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;
    return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null;
  } catch {
    return null;
  }
}

/**
 * Gemini's selected auth type — one enum word ("oauth-personal",
 * "gemini-api-key", …) from settings.json, nothing else from the file.
 */
export function readGeminiAuthMode(home = HOME): string | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, ".gemini/settings.json"), "utf8")) as {
      security?: { auth?: { selectedType?: unknown } };
      selectedAuthType?: unknown;
    };
    const v = j?.security?.auth?.selectedType ?? j?.selectedAuthType;
    return typeof v === "string" && /^[a-z0-9-]{1,40}$/i.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** The exact next thing a person has to do, or null when there is nothing. */
export function nextActionFor(
  spec: ProviderSpec,
  e: Pick<ProviderInventoryEntry, "installed" | "auth" | "probe" | "healthy">,
  channel: "cloud" | "local",
): string | null {
  if (spec.kind === "cli" && !e.installed) return `install: ${spec.install}`;
  if (e.probe && e.probe.detail === WRONG_TOOL) return WRONG_TOOL;
  if (e.probe && !e.probe.ok && looksLikeAgentQuotaIssue(e.probe.detail))
    return "out of quota — wait for the reset or fail over";
  if (e.probe && !e.probe.ok) return `fix: ${e.probe.detail}`;
  if (e.auth === "none") {
    const k = spec.keyEnvs[0];
    return channel === "cloud"
      ? `add ${k} to the cloud runner's env (/opt/loki/runner/.env)`
      : spec.loginFiles.length
        ? `sign in on this computer (run ${spec.bins[0] ?? spec.id} once) or set ${k}`
        : `set ${k}`;
  }
  if (spec.kind === "cli" && !e.probe) return "waiting for its first probe";
  return null;
}

type ProbeCache = Record<string, ProbeRecord>;
const CACHE = path.join(HOME, ".loki", "provider-probes.json");
function readCache(): ProbeCache {
  try {
    return JSON.parse(fs.readFileSync(CACHE, "utf8"));
  } catch {
    return {};
  }
}
function writeCache(c: ProbeCache) {
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify(c));
  } catch {
    /* best effort */
  }
}
let probing = false;

async function waitForProbeSlot(): Promise<void> {
  while (probing) await new Promise((r) => setTimeout(r, 200));
}

async function runDueProbes(
  due: Array<{ spec: ProviderSpec; bin: string }>,
  force: boolean,
): Promise<void> {
  if (!due.length || process.env.LOKI_PROVIDER_PROBES === "off") return;
  if (force) await waitForProbeSlot();
  else if (probing) return;
  probing = true;
  try {
    const c = readCache();
    const stamp = (spec: ProviderSpec, r: { ok: boolean; out: string }) => {
      const ok = r.ok && /PONG/.test(r.out);
      const prev = c[spec.id];
      c[spec.id] = {
        ok,
        at: new Date().toISOString(),
        detail: maskSecrets(r.out.split("\n").filter(Boolean).slice(-1)[0] ?? ""),
        fails: ok ? 0 : prev && !prev.ok ? (prev.fails && prev.fails > 0 ? prev.fails : 1) + 1 : 1,
      };
    };
    if (force) {
      const results = await Promise.all(
        due.map(async ({ spec, bin }) => ({ spec, r: await run(bin, spec.probe!(bin), 120_000) })),
      );
      for (const { spec, r } of results) stamp(spec, r);
      writeCache(c);
    } else {
      for (const { spec, bin } of due) {
        stamp(spec, await run(bin, spec.probe!(bin), 120_000));
        writeCache(c);
      }
    }
  } finally {
    probing = false;
  }
}

/**
 * Inventory for this runner. Cheap: PATH lookup, `--version` (and that the
 * version still belongs to this tool), CLI status or env/file. Real prompts
 * run in the background every PROBE_EVERY_MS after a success, sooner with
 * backoff after a failure, and land in ~/.loki/provider-probes.json.
 * `force` waits for every due prompt so a manual check reports the new result.
 */
export async function probeProviderInventory(
  channel: "cloud" | "local",
  now = Date.now(),
  opts: { force?: boolean } = {},
): Promise<ProviderInventoryEntry[]> {
  const force = opts.force === true;
  let cache = readCache();
  const due: Array<{ spec: ProviderSpec; bin: string }> = [];
  const measured: Array<{
    spec: ProviderSpec;
    bin: string | null;
    installed: boolean;
    version: string | null;
    wrongTool: boolean;
    auth: AuthState;
    via: string | null;
    disabled: boolean;
  }> = [];
  for (const spec of PROVIDERS) {
    const bin = spec.kind === "cli" ? findBin(spec.bins) : null;
    const installed = spec.kind === "gateway" ? true : bin !== null;
    let version: string | null = null;
    let versionRaw = "";
    if (bin && spec.versionArgs) {
      const v = await run(bin, spec.versionArgs, 8000);
      versionRaw = v.out.split("\n")[0] ?? "";
      version = v.ok ? maskSecrets(versionRaw) || null : null;
    }
    const wrongTool = Boolean(bin && version && !versionBelongsTo(spec.id, versionRaw));
    const { auth, via } = wrongTool
      ? { auth: "none" as const, via: null }
      : await resolveAuth(spec, bin);
    const disabled = spec.kind === "cli" && !bin && findDisabledBin(spec.bins);
    measured.push({ spec, bin, installed, version, wrongTool, auth, via, disabled });
    const probe = cache[spec.id] ?? null;
    if (wrongTool) {
      if (force || probe?.detail !== WRONG_TOOL) {
        cache[spec.id] = {
          ok: false,
          at: new Date(now).toISOString(),
          detail: WRONG_TOOL,
          fails: 1,
        };
        writeCache(cache);
      }
    } else if (bin && spec.probe && auth !== "none" && probeIsDue(probe, now, force)) {
      due.push({ spec, bin });
    }
  }
  if (due.length) {
    if (force) await runDueProbes(due, true);
    else if (!probing) void runDueProbes(due, false);
  }
  cache = readCache();
  const out: ProviderInventoryEntry[] = [];
  for (const m of measured) {
    const { spec, bin, installed, version, wrongTool, auth, via, disabled } = m;
    const probe = cache[spec.id] ?? null;
    const fresh = probe ? now - Date.parse(probe.at) < PROBE_FRESH_MS : false;
    const healthy = Boolean(probe?.ok && fresh && installed && auth !== "none" && !wrongTool);
    const adapter = spec.id === "hermes" ? hermesAdapter : findAdapter(spec.id);
    const catalog = bin && !wrongTool ? await adapter?.readModelCatalog?.(bin) : null;
    const models =
      spec.id === "claude" && bin && !wrongTool
        ? await claudeModels(bin, version)
        : catalog?.models;
    const entry = {
      ...(disabled ? { disabled: true } : {}),
      ...(models ? { models } : {}),
      ...(catalog ? { modelDefault: catalog.defaultModel } : {}),
      id: spec.id,
      label: spec.label,
      kind: spec.kind,
      installed,
      path: bin,
      version,
      auth,
      authVia: via,
      expiresAt: auth === "login" ? readLoginExpiry(spec.id) : null,
      authMode: spec.id === "gemini" ? readGeminiAuthMode() : null,
      probe,
      healthy,
      nextAction: null as string | null,
    };
    entry.nextAction = nextActionFor(spec, entry, channel);
    out.push(entry);
  }
  return out;
}

/**
 * Agent ids failover may route to: installed, credentialed, and not known
 * broken. A provider whose last real probe failed is excluded; one not yet
 * probed is kept (unknown is not broken), so a fresh runner still works.
 */
export function usableAgents(inv: readonly ProviderInventoryEntry[]): string[] {
  return inv
    .filter(
      (e) =>
        e.kind === "cli" &&
        e.installed &&
        e.auth !== "none" &&
        !(e.probe && !e.probe.ok && !looksLikeAgentQuotaIssue(e.probe.detail)),
    )
    .map((e) => e.id);
}

export function sanitizeInventory(raw: unknown): ProviderInventoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = new Set(PROVIDERS.map((p) => p.id));
  return raw
    .filter(
      (e): e is ProviderInventoryEntry =>
        !!e && typeof e === "object" && ids.has((e as { id?: string }).id ?? ""),
    )
    .slice(0, PROVIDERS.length)
    .map((e) => ({
      id: e.id,
      label: String(e.label).slice(0, 40),
      kind: e.kind === "gateway" ? "gateway" : "cli",
      installed: e.installed === true,
      path: typeof e.path === "string" ? e.path.slice(0, 200) : null,
      version: typeof e.version === "string" ? maskSecrets(e.version) : null,
      auth: e.auth === "key" || e.auth === "login" ? e.auth : "none",
      authVia: typeof e.authVia === "string" ? e.authVia.slice(0, 80) : null,
      expiresAt:
        typeof e.expiresAt === "string" && Number.isFinite(Date.parse(e.expiresAt))
          ? new Date(e.expiresAt).toISOString()
          : null,
      authMode:
        typeof e.authMode === "string" && /^[a-z0-9-]{1,40}$/i.test(e.authMode) ? e.authMode : null,
      probe:
        e.probe && typeof e.probe === "object"
          ? {
              ok: e.probe.ok === true,
              at: String(e.probe.at).slice(0, 40),
              detail: maskSecrets(String(e.probe.detail ?? "")),
            }
          : null,
      healthy: e.healthy === true,
      nextAction: typeof e.nextAction === "string" ? e.nextAction.slice(0, 200) : null,
      ...(e.disabled === true ? { disabled: true } : {}),
      ...(Array.isArray(e.models)
        ? {
            models: e.models.filter(isModelId).slice(0, 200),
            modelDefault: isModelId(e.modelDefault) ? e.modelDefault : null,
          }
        : {}),
    }));
}
