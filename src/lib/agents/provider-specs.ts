/**
 * The one table of AI tools a machine can report.
 *
 * Client-safe: no fs, no child_process. The runner inventory
 * (`provider-inventory.ts`) probes every entry; the New session dialog and
 * `/api/terminal/launch-options` list every session tool from the same rows.
 * Adding a coding CLI is one entry here.
 */

export type ProviderKind = "cli" | "gateway";

/** How this tool's own model list is read on the machine. */
export type ModelListHow = "cli-help" | "cli-models" | "cli-config" | "none";

export type ProviderSpec = {
  /** Loki agent id where one exists (failover candidates), else a provider id. */
  id: string;
  label: string;
  /** What a person sees in New session. Defaults to `label`. */
  sessionLabel?: string;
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
  /** Env vars the CLI must not see, and ones it is always given. */
  withoutEnv?: readonly string[];
  withEnv?: Readonly<Record<string, string>>;
  /** A one-line non-interactive prompt that must print PONG. */
  probe?: (bin: string) => string[];
  /** Model gateways this CLI can front (informational). */
  fronts?: string[];
  install: string;
  /** Loki can start this CLI in a terminal session. */
  session?: boolean;
  /** Listed, never preselected or auto-picked. */
  lastResort?: boolean;
  /** Off until this account turns it on (Compute). */
  accountSwitch?: boolean;
  /** The CLI has an effort / reasoning level Loki can name. */
  supportsEffort?: boolean;
  modelsHow?: ModelListHow;
};

/** What would let a key or a billed Cloud project stand in for Gemini's sign-in. */
export const GEMINI_KEY_ENVS = [
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
] as const;
/** Gemini CLI's own switch for "Sign in with Google". */
export const GEMINI_SIGN_IN_ENV = { GOOGLE_GENAI_USE_GCA: "true" } as const;

const PONG = "Reply with exactly: PONG";

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    id: "claude",
    label: "Claude Code",
    sessionLabel: "Claude",
    kind: "cli",
    bins: ["claude"],
    versionArgs: ["--version"],
    keyEnvs: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
    loginFiles: [".claude/.credentials.json"],
    statusArgs: ["auth", "status"],
    probe: () => ["-p", PONG],
    install: "npm i -g @anthropic-ai/claude-code",
    session: true,
    supportsEffort: true,
    modelsHow: "cli-help",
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
    session: true,
    supportsEffort: true,
    modelsHow: "cli-config",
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
    session: true,
    accountSwitch: true,
    modelsHow: "cli-models",
  },
  {
    id: "grok",
    label: "Grok Build",
    kind: "cli",
    bins: ["grok"],
    versionArgs: ["--version"],
    keyEnvs: ["XAI_API_KEY", "GROK_DEPLOYMENT_KEY"],
    loginFiles: [".grok/auth.json"],
    statusArgs: ["whoami"],
    probe: () => ["-p", PONG],
    install: "curl -fsSL https://x.ai/cli/install.sh | bash",
    session: true,
    lastResort: true,
    accountSwitch: true,
    modelsHow: "cli-models",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    sessionLabel: "Gemini",
    kind: "cli",
    bins: ["gemini"],
    versionArgs: ["--version"],
    // Only the Google sign-in counts. A key would be billed by the use.
    keyEnvs: [],
    withoutEnv: GEMINI_KEY_ENVS,
    withEnv: GEMINI_SIGN_IN_ENV,
    loginFiles: [".gemini/oauth_creds.json", ".gemini/gemini-credentials.json"],
    probe: () => ["--skip-trust", "-p", PONG],
    install: "npm i -g @google/gemini-cli",
    session: true,
    modelsHow: "cli-models",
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
    modelsHow: "none",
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
    modelsHow: "none",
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
    modelsHow: "none",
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
    modelsHow: "cli-models",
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
    modelsHow: "none",
  },
];

/** Session tools New session can start, in registry order. Grok stays last. */
export function sessionToolSpecs(): ProviderSpec[] {
  const session = PROVIDERS.filter((p) => p.session);
  return [...session.filter((p) => !p.lastResort), ...session.filter((p) => p.lastResort)];
}

export function sessionToolLabel(spec: ProviderSpec): string {
  return spec.sessionLabel ?? spec.label;
}
