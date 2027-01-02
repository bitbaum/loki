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
import { claudePlanWord, codexPlanWord, planWord } from "@bitbaum/ai-kit/market";
import { sanitizeToolUpdate, type ToolUpdate } from "./tool-updates";
import { parkedNote } from "./turned-off";
import { parseClaudeModelAliases } from "./claude-models";
import { findAdapter } from "./index";
import { hermesAdapter } from "./hermes";
import { readClaudeLimits } from "./claude-limits";
import { readCodexLimits } from "./codex-limits";
import { isModelId } from "./model-catalog";
import { sanitizeToolLimits, tightestWindow, type ToolLimits } from "./tool-limits";
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import { PROVIDERS, type ProviderKind, type ProviderSpec } from "./provider-specs";
import fs from "fs";
import os from "os";
import path from "path";
import { quietExec } from "@/lib/quiet-exec";
import { namesLokiTypes, toolCommandList, unknownCommands } from "./command-lists";

export { PROVIDERS, type ProviderKind, type ProviderSpec } from "./provider-specs";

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
  /** What the parked file's name adds: a date, and a word ("2026-12-01-ask-G"). */
  disabledNote?: string;
  /** The model aliases this CLI can be started with, most capable first,
   *  read from the CLI's own help (Claude: lib/agents/claude-models). */
  models?: string[];
  modelDefault?: string | null;
  /** Epoch milliseconds from a CLI refusal observed on this runner. */
  cooldownUntil?: number;
  /** When the model list was read on the machine (ISO). */
  modelsReadAt?: string | null;
  /** Its limits as the tool itself reports them. Absent when it reports none:
   *  that is unknown, never plenty. */
  limits?: ToolLimits | null;
  /** The plan the sign-in is on, in the tool's own word ("max_20x", "plus").
   *  Absent when it says none: a key, or a tool that keeps it to itself. */
  plan?: string;
  /** What Loki last did about its version there (lib/agents/tool-updates). */
  update?: ToolUpdate | null;
  /** Commands Loki knows that this version does not (R62), and whether that
   *  was read in the tool's own list. */
  commands?: { unknown: string[]; listed: boolean };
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
  if (force) {
    // A full re-probe still reuses a result younger than a minute: the cheap
    // checks (binary, sign-in) already answered, and a model call is spent
    // only when nothing cheaper can (R100).
    if (prev) {
      const age = now - Date.parse(prev.at);
      if (Number.isFinite(age) && age < 60_000) return false;
    }
    return true;
  }
  if (!prev) return true;
  const age = now - Date.parse(prev.at);
  if (!Number.isFinite(age)) return true;
  if (prev.ok) return age > intervalMs;
  return age > probeRetryMs(prev.fails && prev.fails > 0 ? prev.fails : 1);
}

/**
 * The tool answered in a session after its last good check: that is the check,
 * and no prompt is spent on another (R100). A failed check is always repeated:
 * a rewritten limits file alone does not prove that the fault is gone.
 */
export function answeredSince(
  prev: ProbeRecord | null | undefined,
  limits: ToolLimits | null | undefined,
  now: number,
  intervalMs = providerProbeIntervalMs(),
): ProbeRecord | null {
  if (!limits || (prev && !prev.ok) || (tightestWindow(limits, now)?.used ?? 0) >= 1) return null;
  const at = Date.parse(limits.readAt);
  if (!Number.isFinite(at) || at > now || now - at > intervalMs) return null;
  if (prev && at <= Date.parse(prev.at)) return null;
  return { ok: true, at: limits.readAt, detail: "answered in a session", fails: 0 };
}

/** Its own limits say it is used up and it refused when asked: asking again
 *  before the reset only gets the same refusal. */
export function refusesUntilReset(
  prev: ProbeRecord | null | undefined,
  limits: ToolLimits | null | undefined,
  now: number,
): boolean {
  if (!prev || prev.ok || !looksLikeAgentQuotaIssue(prev.detail)) return false;
  return (tightestWindow(limits, now)?.used ?? 0) >= 1;
}

function limitsOf(id: string): ToolLimits | null {
  if (id === "codex") return readCodexLimits(HOME);
  return id === "claude" ? readClaudeLimits(HOME) : null;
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
    ["gemini", /\bgemini\b/i],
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
 * The parked file's name when one of `bins` sits in a bin folder under a "switched off" name:
 * `<bin>.disabled`, `<bin>.disabled-<anything>`, `<bin>.off`. Only the file's
 * name is read. A CLI parked this way used to read "not installed", which
 * sent the owner looking for an install that was already there.
 */
export function findDisabledBin(bins: string[], dirs: string[] = binDirs()): string | null {
  for (const d of dirs) {
    let names: string[];
    try {
      names = fs.readdirSync(d);
    } catch {
      continue;
    }
    const parked = names.find((n) =>
      bins.some((b) => n.startsWith(`${b}.disabled`) || n === `${b}.off`),
    );
    if (parked) return parked;
  }
  return null;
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

async function run(
  bin: string,
  args: string[],
  timeoutMs: number,
  spec?: Pick<ProviderSpec, "withoutEnv" | "withEnv">,
): Promise<{ ok: boolean; out: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env, ...spec?.withEnv };
  for (const name of spec?.withoutEnv ?? []) delete env[name];
  const r = await quietExec(bin, args, {
    timeout: timeoutMs,
    cwd: os.tmpdir(),
    env: { ...env, PATH: `${path.dirname(bin)}:${process.env.PATH ?? ""}` },
    maxBuffer: 1 << 20,
  });
  // A tool that cannot start says nothing itself: the reason is what is shown.
  return {
    ok: r.ok,
    out: `${r.stdout}${r.stderr}` || (r.cannotStart ? `can't start: ${r.cannotStart}` : ""),
  };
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

/** Codex keeps its plan in the claims of its own sign-in. One word is read; the
 *  token itself never leaves this function. */
export function readCodexPlan(home = HOME): string | null {
  try {
    const file = path.join(process.env.CODEX_HOME || path.join(home, ".codex"), "auth.json");
    return codexPlanWord(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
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
): Promise<{ auth: AuthState; via: string | null; plan?: string }> {
  const key = spec.keyEnvs.find((k) => (env[k] ?? "").trim().length > 0);
  if (key) return { auth: "key", via: key };
  if (bin && spec.statusArgs?.length) {
    const r = await run(bin, spec.statusArgs, 15_000);
    const said = statusSaysSignedIn(spec.id, r.out, r.ok);
    if (said === true) {
      const plan = claudePlanWord(r.out) ?? (spec.id === "codex" ? readCodexPlan(home) : null);
      return {
        auth: "login",
        via: `${spec.bins[0] ?? spec.id} ${spec.statusArgs.join(" ")}`,
        ...(plan ? { plan } : {}),
      };
    }
    if (said === false) return { auth: "none", via: null };
  }
  return authOf(spec, env, home);
}

/**
 * Expiry of a login, from the credential's metadata field only. Reads the
 * file, returns one ISO date or null; the content never leaves this function.
 */
type CredMeta = {
  claudeAiOauth?: { expiresAt?: unknown };
  expiry_date?: unknown;
  expiresAt?: unknown;
};
export function readLoginExpiry(id: string, home = HOME): string | null {
  const candidates: Record<string, Array<{ file: string; pick: (j: CredMeta) => unknown }>> = {
    claude: [{ file: ".claude/.credentials.json", pick: (j) => j?.claudeAiOauth?.expiresAt }],
    gemini: [{ file: ".gemini/oauth_creds.json", pick: (j) => j?.expiry_date ?? j?.expiresAt }],
  };
  const list = candidates[id];
  if (!list) return null;
  for (const s of list) {
    try {
      const v = s.pick(JSON.parse(fs.readFileSync(path.join(home, s.file), "utf8")));
      const t = typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;
      if (Number.isFinite(t) && t > 0) return new Date(t).toISOString();
    } catch {
      // try next credential file
    }
  }
  return null;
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
    return "out of quota, wait for the reset or switch AI tool";
  if (e.probe && !e.probe.ok) return `fix: ${e.probe.detail}`;
  if (e.auth === "none") {
    const k = spec.keyEnvs[0];
    if (!k) return `sign in on that machine (run ${spec.bins[0] ?? spec.id} once)`;
    return channel === "cloud"
      ? `add ${k} to Loki Cloud's env (/opt/loki/runner/.env)`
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
        due.map(async ({ spec, bin }) => ({
          spec,
          r: await run(bin, spec.probe!(bin), 120_000, spec),
        })),
      );
      for (const { spec, r } of results) stamp(spec, r);
      writeCache(c);
    } else {
      for (const { spec, bin } of due) {
        stamp(spec, await run(bin, spec.probe!(bin), 120_000, spec));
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
    disabled: string | null;
    limits: ToolLimits | null;
    plan: string | null;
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
    const signIn: Awaited<ReturnType<typeof resolveAuth>> = wrongTool
      ? { auth: "none", via: null }
      : await resolveAuth(spec, bin);
    const { auth, via } = signIn;
    const disabled = spec.kind === "cli" && !bin ? findDisabledBin(spec.bins) : null;
    const limits = installed ? limitsOf(spec.id) : null;
    const plan = auth === "login" ? (signIn.plan ?? planWord(limits?.plan)) : null;
    measured.push({ spec, bin, installed, version, wrongTool, auth, via, disabled, limits, plan });
    const seen = wrongTool || auth === "none" ? null : answeredSince(cache[spec.id], limits, now);
    if (seen && !force) {
      cache[spec.id] = seen;
      writeCache(cache);
    }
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
    } else if (
      bin &&
      spec.probe &&
      auth !== "none" &&
      probeIsDue(probe, now, force) &&
      (force || !refusesUntilReset(probe, limits, now))
    ) {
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
    const { spec, bin, installed, version, wrongTool, auth, via, disabled, limits, plan } = m;
    const probe = cache[spec.id] ?? null;
    const fresh = probe ? now - Date.parse(probe.at) < PROBE_FRESH_MS : false;
    const healthy = Boolean(probe?.ok && fresh && installed && auth !== "none" && !wrongTool);
    const adapter = spec.id === "hermes" ? hermesAdapter : findAdapter(spec.id);
    const catalog = bin && !wrongTool ? await adapter?.readModelCatalog?.(bin) : null;
    const models =
      spec.id === "claude" && bin && !wrongTool
        ? await claudeModels(bin, version)
        : catalog?.models;
    const modelsReadAt = models ? new Date(now).toISOString() : null;
    const list = wrongTool ? null : await toolCommandList(spec.id, bin, version);
    const entry = {
      ...(bin && namesLokiTypes(spec.id).length
        ? {
            commands: {
              unknown: unknownCommands(spec.id, version, list),
              listed: list !== null,
            },
          }
        : {}),
      ...(limits ? { limits } : {}),
      ...(plan ? { plan } : {}),
      ...(disabled ? { disabled: true, disabledNote: parkedNote(disabled) } : {}),
      ...(models ? { models, modelsReadAt } : {}),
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

/**
 * Gemini as Loki means it: Gemini CLI with the Google sign-in. A builder from
 * before 2 Jan 2027 reports Antigravity (`agy`) under this id, and counts an
 * API key as a sign-in. Neither stands in for it, so neither is taken as it.
 */
function onlyGemini(e: ProviderInventoryEntry): ProviderInventoryEntry {
  if (e.id !== "gemini") return e;
  const other =
    /(?:^|[\\/])agy[^\\/]*$/i.test(e.path ?? "") || /antigravity/i.test(e.authVia ?? "");
  const keyed = e.auth === "key" || /api-?key|vertex/i.test(e.authMode ?? "");
  if (!other && !keyed) return e;
  const { models: _models, limits: _limits, modelDefault: _default, ...rest } = e;
  return {
    ...rest,
    installed: !other && e.installed,
    path: other ? null : e.path,
    version: other ? null : e.version,
    auth: "none",
    authVia: null,
    probe: null,
    healthy: false,
  };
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
    .map(onlyGemini)
    .map((e) => ({
      ...(typeof e.cooldownUntil === "number" && Number.isFinite(e.cooldownUntil)
        ? { cooldownUntil: e.cooldownUntil }
        : {}),
      ...(e.limits ? { limits: sanitizeToolLimits(e.limits) } : {}),
      ...(planWord(e.plan) ? { plan: e.plan } : {}),
      ...(e.update ? { update: sanitizeToolUpdate(e.update) } : {}),
      ...(e.commands && Array.isArray(e.commands.unknown)
        ? {
            commands: {
              unknown: e.commands.unknown
                .filter((c) => typeof c === "string" && /^\/[\w:-]{1,40}$/.test(c))
                .slice(0, 40),
              listed: e.commands.listed === true,
            },
          }
        : {}),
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
      ...(e.disabled === true && typeof e.disabledNote === "string"
        ? { disabledNote: parkedNote(`x.disabled-${e.disabledNote}`) }
        : {}),
      ...(Array.isArray(e.models)
        ? {
            models: e.models.filter(isModelId).slice(0, 200),
            modelDefault: isModelId(e.modelDefault) ? e.modelDefault : null,
            modelsReadAt:
              typeof e.modelsReadAt === "string" && Number.isFinite(Date.parse(e.modelsReadAt))
                ? new Date(e.modelsReadAt).toISOString()
                : null,
          }
        : {}),
    }));
}
