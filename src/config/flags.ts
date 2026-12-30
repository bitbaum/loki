/**
 * The flag registry: every environment variable named LOKI_* that code under
 * src/ reads, in one list (redesign PRD R1.1).
 *
 * Each entry says what kind of thing it is, which part of the product owns
 * it, what happens when it is unset, what it changes, and who may turn it on.
 * The text is written from the code that reads the variable, and `default`
 * and `onWhen` mirror how that code parses it.
 *
 * Three kinds:
 *   switch   changes what the product does: on or off, or a mode.
 *   setting  an address, path, number or name the deployment supplies.
 *   secret   a credential. Its value is never printed; `flagState` reports
 *            only whether it is set.
 *
 * Switches that charge money, open sign-ups, or let other people run work on
 * the owner's machines are turned on only by the owner (PRD 12.3). They carry
 * `guarded: true` and `turnedOnBy: "owner"`. Everything else is the
 * operator's to set on the server or the runner.
 *
 * `plannedOnly` marks a switch the PRD names that no code reads yet. It is
 * listed so the name and its rule exist before the code does.
 *
 * `aliased` marks a name read through the brand prefixes: APP_<KEY> first,
 * then LOKI_<KEY> (src/lib/brand-env.ts). `flagState`
 * resolves it in the same order.
 *
 * A test enforces this file: scripts/test/flags-registry.ts fails when code
 * under src/ reads a LOKI_* name that is not listed here, and when a listed
 * name that is not `plannedOnly` is no longer read anywhere. Add the entry in
 * the same change that adds the read, and remove it with the last read.
 *
 * Names that start with NEXT_PUBLIC_LOKI_ are build-time public values, not
 * LOKI_* flags, and are not listed.
 */

export type FlagKind = "switch" | "setting" | "secret";

/**
 * How the reading code decides a switch is on.
 * `is`: on only when the value equals this string.
 * `isNot`: on unless the value equals this string (so unset is on).
 * `trim` and `lower` say whether the code trims or lower-cases first.
 */
export type FlagOnWhen =
  | { is: string; trim?: boolean; lower?: boolean }
  | { isNot: string; trim?: boolean; lower?: boolean };

export type Flag = {
  name: string;
  kind: FlagKind;
  /** The part of the product that owns it. */
  owner: string;
  /** What happens when it is unset, as the reading code has it. */
  default: string;
  /** One sentence on what it changes. */
  changes: string;
  turnedOnBy: "owner" | "operator";
  /** A PRD 12.3 switch: only the owner turns it on. */
  guarded?: true;
  /** Named by the PRD, not read by any code yet. */
  plannedOnly?: true;
  /** Also read as APP_<KEY> (first). */
  aliased?: true;
  /** Switches only: how the code reads "on". */
  onWhen?: FlagOnWhen;
};

export const FLAGS = [
  {
    name: "LOKI_AGENT_DETECT_TTL_SECONDS",
    kind: "setting",
    owner: "AI tools",
    default: "300",
    changes: "How long a tool availability check is reused, in seconds.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_AGENT_ENV",
    kind: "switch",
    owner: "Sessions",
    default: "off",
    changes:
      "When set to allowlist, a new agent process gets only shell basics, the AI tool keys, the names in LOKI_AGENT_ENV_EXTRA and what its own launch passes, instead of the runner's whole environment.",
    turnedOnBy: "operator",
    onWhen: { is: "allowlist", trim: true },
  },
  {
    name: "LOKI_AGENT_ENV_EXTRA",
    kind: "setting",
    owner: "Sessions",
    default: "empty: no extra names",
    changes:
      "Comma-separated variable names an agent process also keeps when LOKI_AGENT_ENV is allowlist.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_AGENT_IDLE_CLOSE_HOURS",
    kind: "setting",
    owner: "Sessions",
    default: "6",
    changes:
      "Hours an open agent session on Loki Cloud may stay quiet before it is closed; 0 switches the closing off.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_AGENT_MAX_OPEN",
    kind: "setting",
    owner: "Sessions",
    default: "5",
    changes:
      "How many agent sessions may be at work at once on Loki Cloud. One quiet for ten minutes takes no place, up to five open in all.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_ALLOW_LEGACY_DAEMON_TOKEN",
    kind: "switch",
    owner: "Accounts",
    default: "off",
    changes:
      "Lets a request that carries the shared LOKI_DAEMON_TOKEN act as the default account; without it only per-person agent tokens are accepted.",
    turnedOnBy: "operator",
    aliased: true,
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_AUTO_DISPATCH",
    kind: "switch",
    owner: "Dispatch",
    default: "off",
    changes:
      "Lets Loki start an agent run again by itself after a refused or unclaimed run; off leaves the run as Failed with a Retry button.",
    turnedOnBy: "operator",
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_BASE_URL",
    kind: "setting",
    owner: "Runner",
    default: "the app's own address",
    changes:
      "The Loki address the doctor check calls with the runner's token; it is read from the runner's env file, not from the server's environment.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BOT_BROWSER_DIR",
    kind: "setting",
    owner: "Browser tasks",
    default: "loki-bot-browser in the system temp folder",
    changes: "The folder that holds the task browser's profile and its screenshots.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BOT_BROWSER_MEM_MB",
    kind: "setting",
    owner: "Browser tasks",
    default: "700",
    changes:
      "Megabytes the whole task browser may use before its session is closed; values outside 200 to 4000 are ignored.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BOX_DEV_ROOT",
    kind: "setting",
    owner: "Runner",
    default: "the dev folder in the home directory",
    changes:
      "The folder project checkouts live in on the server; previews are created under it only when it is set.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BOX_MEMORY_MAX",
    kind: "setting",
    owner: "Sandbox",
    default: "4.5g",
    changes:
      "The floor for how much memory one agent container may hold. The runner may raise it to half of free memory, never above total minus a 3 GB reserve, and stops a session over the cap only when the machine itself is short of memory.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BOX_WATCHDOG",
    kind: "setting",
    owner: "Sandbox",
    default: "act",
    changes:
      "What the runner does with an agent container that has frozen or holds too much memory: act warns at 80% of the cap and stops it only when the machine is under pressure, a minute after telling the session, log only says so, off stops the watch.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BUILD_ENGINE_ANTHROPIC_KEY",
    kind: "secret",
    owner: "Build",
    default: "unset: Loki's own AI tool key is not offered",
    changes:
      "Loki's own Anthropic key; when it is set, an account may choose to run builds on it, under the monthly cap.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BUILD_INTENT_SECRET",
    kind: "secret",
    owner: "Integrations",
    default: "unset: the OrangeCat build handoff is refused",
    changes:
      "The shared secret that verifies a build handoff from OrangeCat; shorter than 32 characters counts as unset.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_BUSINESS_INPUTS_FILE",
    kind: "setting",
    owner: "Business",
    default: "unset: Business says the model's inputs are not on this server and shows no figure",
    changes:
      "The path on the server of Finance's inputs as JSON (costs, fees, rules). Business reads it to show the financial model. The numbers are the company's and are kept out of the repository.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_CADDYFILE",
    kind: "setting",
    owner: "Sites",
    default: "the server's Caddyfile",
    changes:
      "The path of the web server's config that the live-address guard reads to know which public domains this server hosts.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_CLOUD_PLACE",
    kind: "setting",
    owner: "Compute",
    default:
      "unset: Compute names Loki Cloud as a server with no place until the Hetzner list answers",
    changes:
      "Where Loki Cloud is, shown on Compute when the Hetzner server list is not available. When that list answers, the place comes from the server Loki uses.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_COMPUTER_SHARING",
    kind: "switch",
    owner: "Machines",
    default: "off",
    changes:
      "Lets a person invite others to a computer of their own, and lets those guests run work there, sealed off from the owner's files. Off, no computer is handed a guest's job and running ones stop. A Linux computer with Podman or Docker and Loki Desktop 0.8.97 or newer can take guest work.",
    turnedOnBy: "operator",
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_COMPUTE_SALES_OPEN",
    kind: "switch",
    owner: "Billing",
    default: "off",
    changes:
      "Puts the Loki Cloud offers on More power on sale: people ask, you answer in Business, and each offer shows the price you set there, or that the price is on request. Loki charges nothing. It also lets the price rules quote money (lib/compute/pricing). Listings by other people do not need it.",
    turnedOnBy: "owner",
    guarded: true,
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_CONTEXT_PACKET",
    kind: "switch",
    owner: "Sessions",
    default: "off",
    changes:
      "When an AI tool takes work over from another one, it also gets what Loki knows about the project, dated and within a size limit. Other starts are unchanged.",
    turnedOnBy: "operator",
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_DAEMON_TOKEN",
    kind: "secret",
    owner: "Accounts",
    default: "unset: no shared runner token",
    changes:
      "The old shared runner token; it is honoured only while LOKI_ALLOW_LEGACY_DAEMON_TOKEN is on, and the doctor check compares it with the runner's token file.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_DATA_SITES",
    kind: "switch",
    owner: "Sites",
    default: "off",
    changes:
      "Makes a new content-only site a database row served by the sites service; off keeps those kinds on the repository path.",
    turnedOnBy: "operator",
    onWhen: { is: "1", trim: true },
  },
  {
    name: "LOKI_DEFAULT_TIMEZONE",
    kind: "setting",
    owner: "Platform",
    default: "Europe/Zurich",
    changes: "The time zone used for schedules, the calendar and the clock when none is stored.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_DEFAULT_USER_EXTERNAL_ID",
    kind: "setting",
    owner: "Platform",
    default: "self",
    changes: "The marker that names the account holder's own entry, so people lists leave it out.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_DEFAULT_USER_NAME",
    kind: "setting",
    owner: "Platform",
    default: "there",
    changes: "The name shown when the signed-in session carries none.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_DESKTOP_BIN",
    kind: "setting",
    owner: "Loki Desktop",
    default: "unset: a terminal keeps the process environment it was given",
    changes:
      "When the Nix wrapper sets this to the packaged loki-desktop binary, a terminal the app opens drops NODE_ENV and LD_LIBRARY_PATH so a person's shell does not inherit Electron's values.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_DESKTOP_RELEASES_DIR",
    kind: "setting",
    owner: "Loki Desktop",
    default: "/opt/loki/desktop-releases",
    changes:
      "The folder on the server that Loki Desktop's installers and update manifests are served from, at /download/desktop/<file> (lib/desktop-releases). scripts/publish-desktop.sh fills it.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_EXECUTOR",
    kind: "switch",
    owner: "Sandbox",
    default: "off: agents run in a local terminal",
    changes:
      "When set to sandbox, agents run in sealed containers and the runner offers no plain shell.",
    turnedOnBy: "operator",
    onWhen: { is: "sandbox" },
  },
  {
    name: "LOKI_FLEET_BRIEF_FETCH",
    kind: "switch",
    owner: "Fleet",
    default: "on",
    changes:
      "When set to off, the fleet facts come from the saved snapshot and are not fetched from GitHub.",
    turnedOnBy: "operator",
    onWhen: { isNot: "off" },
  },
  {
    name: "LOKI_GATEWAY_DEVICE_KEY_B64",
    kind: "secret",
    owner: "Integrations",
    default: "unset: no device identity",
    changes: "The private key Loki signs with when it connects to the OpenClaw gateway.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_GROQ_DAILY_TOKENS",
    kind: "setting",
    owner: "Chat",
    default: "the daily figure built into @bitbaum/ai-kit",
    changes: "The day's token budget counted for Groq in the free chat pool.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_GROQ_MODELS",
    kind: "setting",
    owner: "Chat",
    default: "the model list built into @bitbaum/ai-kit",
    changes: "The Groq models the chat chain tries, in order.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_GROQ_TPM",
    kind: "setting",
    owner: "Chat",
    default: "8000",
    changes:
      "Tokens a minute assumed for Groq's free tier, which sets how large one chat prompt may be there.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_HELPER_SERVICES",
    kind: "setting",
    owner: "Sandbox",
    default: "loki-embed",
    changes:
      "Loki's own helper services on the server, by name: when memory runs short, one of these is named as the first thing to stop.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_IMPROVE_APP",
    kind: "switch",
    owner: "Business",
    default: "off",
    changes:
      "Shows the owner the button Improve this app in Business. Each press starts one session that examines the app and leaves a draft pull request; it uses the owner's own AI plan.",
    turnedOnBy: "operator",
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_INJECT_PICKUP_SECONDS",
    kind: "setting",
    owner: "Sessions",
    default: "5",
    changes: "How long the builder waits for an agent to pick up input, in seconds.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_LANES_LIVE_MAX",
    kind: "setting",
    owner: "Sandbox",
    default: "3",
    changes:
      "How many agent containers may be running at once, idle ones included; never below LOKI_LANES_WORKING_MAX.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_LANES_WORKING_MAX",
    kind: "setting",
    owner: "Sandbox",
    default: "2",
    changes: "How many agent containers may be working at once.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_LANE_MAX_SWAP_PERCENT",
    kind: "setting",
    owner: "Sandbox",
    default: "60",
    changes: "Swap share the builder reports as its limit. It holds no session back.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_LANE_MIN_MEMORY_MB",
    kind: "setting",
    owner: "Sandbox",
    default: "3072",
    changes: "Free memory in MB required before starting a session.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_LOCALE",
    kind: "setting",
    owner: "Platform",
    default: "en-CH",
    changes: "The locale dates, times and numbers are formatted in.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_MARKETPLACE_OPEN",
    kind: "switch",
    owner: "Billing",
    default: "off",
    changes:
      "Opens the marketplace: people offer their own computers, others ask to use them, free or for a price paid to the owner on OrangeCat. Loki never holds money. Publishing also needs LOKI_COMPUTER_SHARING, because access is a share of the computer. While this is off, a listing can be prepared as a draft and nothing goes live.",
    turnedOnBy: "owner",
    guarded: true,
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_MCP_RESOURCE",
    kind: "setting",
    owner: "Integrations",
    default: "https://<app domain>/api/mcp",
    changes:
      "The address an OrangeCat access token must be issued for before Loki's MCP accepts it.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_MODEL",
    kind: "setting",
    owner: "Chat",
    default: "unset: the chain starts at its first usable model",
    changes: "The model Loki's chat starts from; the rest of the chain still serves as fallback.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_OPENROUTER_DAILY_TOKENS",
    kind: "setting",
    owner: "Chat",
    default: "the daily figure built into @bitbaum/ai-kit",
    changes: "The day's token budget counted for OpenRouter in the free chat pool.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_OPENROUTER_MODELS",
    kind: "setting",
    owner: "Chat",
    default: "the model list built into @bitbaum/ai-kit",
    changes: "The OpenRouter models the chat chain tries, in order.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_OPERATOR_USER_ID",
    kind: "setting",
    owner: "Accounts",
    default: "unset: nobody is the operator",
    changes: "The user id of the one account that holds the operator's powers on this deployment.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_OPS_USER_ID",
    kind: "setting",
    owner: "Accounts",
    default: "unset",
    changes:
      "An older name for the operator's user id, read as a fallback; if it disagrees with LOKI_OPERATOR_USER_ID, nobody is the operator.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_PARALLEL_DISPATCH",
    kind: "switch",
    owner: "Dispatch",
    default: "off",
    changes:
      "Lets a run that stands apart start beside the project's open run in its own lane, instead of waiting behind it.",
    turnedOnBy: "operator",
    onWhen: { is: "true" },
  },
  {
    name: "LOKI_PAYMENTS_OPEN",
    kind: "switch",
    owner: "Billing",
    default: "off",
    changes:
      "Opens paid checkout: a paid plan's button sends a person to its OrangeCat payment page only when this is on and that plan's address is set.",
    turnedOnBy: "owner",
    guarded: true,
    onWhen: { is: "1", trim: true },
  },
  {
    name: "LOKI_PERSONAL_SESSION_KEY",
    kind: "secret",
    owner: "Chat",
    default: "unset: every account has its own thread",
    changes:
      "The key of the operator's own conversation; questions from the operator's account join it, and no other account ever does.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_PRD_PRIVATE_ROOT",
    kind: "setting",
    owner: "PRD",
    default: "unset: no private PRDs are read",
    changes:
      "The folder private PRDs are read from, one subfolder for each repository. Only the operator's own account reads them.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_PREVIEWS_ROOT",
    kind: "setting",
    owner: "Previews",
    default: "previews under LOKI_BOX_DEV_ROOT, or none when that is unset too",
    changes: "The folder that holds every preview site.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_PREVIEW_CODE",
    kind: "secret",
    owner: "Previews",
    default: "unset: previews are switched off",
    changes: "The access code a visitor types to open a preview site.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_PROMPT_LOG",
    kind: "setting",
    owner: "Sessions",
    default: "on",
    changes:
      "Whether this machine sends the prompts given to its AI tools in your projects, and the commits made there, to your account. off sends none.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_PROMPT_TOKENS_MAX",
    kind: "setting",
    owner: "Chat",
    default: "24000",
    changes: "The largest chat prompt, in tokens, sent to a model that is not on Groq's free tier.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_PROVIDER_LOGIN",
    kind: "switch",
    owner: "AI tools",
    default: "on",
    changes:
      "When set to off, Compute stops starting an AI tool's own sign-in on a machine and points at the terminal. On, a person signs in on a computer of their own; on Loki Cloud only the operator can.",
    turnedOnBy: "operator",
    onWhen: { isNot: "off", trim: true, lower: true },
  },
  {
    name: "LOKI_PROVIDER_PROBES",
    kind: "switch",
    owner: "AI tools",
    default: "on",
    changes:
      "When set to off, the AI tool inventory stops running its periodic checks of each installed tool.",
    turnedOnBy: "operator",
    onWhen: { isNot: "off" },
  },
  {
    name: "LOKI_PROVIDER_PROBE_INTERVAL_SECONDS",
    kind: "setting",
    owner: "AI tools",
    default: "21600",
    changes:
      "Time between successful AI tool checks, in seconds. A failed check retries sooner, with backoff.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_REGISTER_SITE_SCRIPT",
    kind: "setting",
    owner: "Sites",
    default: "the released copy of register-site.sh, then the one in the Loki checkout",
    changes: "The path of the script that registers a new site on the server.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_REPO_ROOT",
    kind: "setting",
    owner: "Sites",
    default: "loki inside the dev folder",
    changes: "The Loki checkout the site scripts are found in; it is also handed to those scripts.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_RUNNER_AS",
    kind: "setting",
    owner: "Compute",
    default: "empty: Loki Cloud's own runner",
    changes:
      "What the runner without a screen is: desktop for a person's own computer, server for a server they added, which takes only work sent to it by name.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_RUNNER_LIMITS_FILE",
    kind: "setting",
    owner: "Sandbox",
    default: "/etc/loki-runner/limits.json",
    changes: "Where a runner reads its machine's limits (infra/loki-runner).",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_CPUS",
    kind: "setting",
    owner: "Sandbox",
    default: "2",
    changes: "The CPU limit given to each agent container.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_DOCKER_ARGS",
    kind: "setting",
    owner: "Sandbox",
    default: "empty: no extra arguments",
    changes: "Extra arguments, separated by spaces, added when an agent container is started.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_IMAGE",
    kind: "setting",
    owner: "Sandbox",
    default: "loki-agent:latest under podman, ubuntu:24.04 under docker",
    changes: "The container image an agent runs in.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_MEMORY",
    kind: "setting",
    owner: "Sandbox",
    default: "4g",
    changes: "The memory limit given to each agent container.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_MOUNT",
    kind: "setting",
    owner: "Sandbox",
    default: "rw",
    changes: "Whether the workspace is mounted writable (rw) or read-only (ro) in the container.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_NETWORK",
    kind: "setting",
    owner: "Sandbox",
    default: "bridge under podman, none under docker",
    changes: "Whether an agent container has network access (bridge) or none.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_OCI_RUNTIME",
    kind: "setting",
    owner: "Sandbox",
    default: "unset: the container tool's own default",
    changes: "Under podman, the OCI runtime asked for, such as runsc.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_PIDS",
    kind: "setting",
    owner: "Sandbox",
    default: "512",
    changes: "The most processes one agent container may hold.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_RUNTIME",
    kind: "setting",
    owner: "Sandbox",
    default: "docker",
    changes: "Which container tool runs agent containers: docker or podman.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_USER",
    kind: "setting",
    owner: "Sandbox",
    default: "current",
    changes: "Whether the agent runs in the container as the current user or as root.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SANDBOX_WORKSPACE_ROOT",
    kind: "setting",
    owner: "Sandbox",
    default: "the home directory under podman, its dev folder under docker",
    changes: "The folder an agent's working directory must be inside to run in a container.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SESSION_STALL_MINUTES",
    kind: "setting",
    owner: "Sessions",
    default: "5",
    changes: "Minutes without activity before a working session is marked stalled.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SESSION_TMP",
    kind: "setting",
    owner: "Sandbox",
    default: "off",
    changes:
      "keep makes a sealed session's temporary folder a volume of its own, so what is in it is still there when the session goes on after a stop; it is removed two weeks after it was made. Try it on one builder first: it changes how every sealed session starts.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SESSION_TOKEN",
    kind: "secret",
    owner: "Accounts",
    default: "empty",
    changes: "A session cookie value the smoke test scripts sign in with.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_SHELL",
    kind: "switch",
    owner: "Sessions",
    default: "on",
    changes: "When set to off, the runner offers no plain shell.",
    turnedOnBy: "operator",
    onWhen: { isNot: "off", trim: true, lower: true },
  },
  {
    name: "LOKI_SIGNUPS_OPEN",
    kind: "switch",
    owner: "Accounts",
    default: "off",
    changes:
      "Lets new people create an account; off means only someone the operator invited can join. Only the exact value true opens it. What the owner chose in Business wins over it.",
    turnedOnBy: "owner",
    guarded: true,
    onWhen: { is: "true" },
  },
  {
    name: "LOKI_SITES_BASE_DOMAIN",
    kind: "setting",
    owner: "Sites",
    default: "orangecat.ch",
    changes: "The domain new sites get their address under.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SITES_ENGINE_LIVE",
    kind: "switch",
    owner: "Sites",
    default: "off",
    changes:
      "Hands published data sites and previews to the deployed sites service (308 from /s/<slug> and /site-preview/<id>, and the published address becomes that service's); off, Loki renders them itself.",
    turnedOnBy: "operator",
    onWhen: { is: "1", trim: true },
  },
  {
    name: "LOKI_SITES_IP",
    kind: "setting",
    owner: "Sites",
    default: "the address configured in scripts/hetzner/_box-env.sh",
    changes:
      "The IPv4 address a site's domain must point at; it also counts as one of the server's own addresses.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SITES_IPV6",
    kind: "setting",
    owner: "Sites",
    default: "unset: IPv6 records are not checked against an address",
    changes: "The IPv6 address a site's domain is checked against.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SITES_PREVIEW_HOST",
    kind: "setting",
    owner: "Sites",
    default: "sites.<LOKI_SITES_BASE_DOMAIN>",
    changes: "The host an unpublished version of a site is shown on.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_SITE_CD_AUTO",
    kind: "switch",
    owner: "Sites",
    default: "on",
    changes: "When set to 0, a new site is not registered on the server automatically.",
    turnedOnBy: "operator",
    onWhen: { isNot: "0" },
  },
  {
    name: "LOKI_SITE_FACTORY",
    kind: "switch",
    owner: "Sites",
    default: "off",
    changes:
      "Lets this runner create and retire sites: their repositories, host names and certificates.",
    turnedOnBy: "operator",
    onWhen: { is: "1" },
  },
  {
    name: "LOKI_SNAPSHOT_ROOT",
    kind: "setting",
    owner: "Sessions",
    default: "~/.loki/snapshots",
    changes: "Where a stop copies uncommitted files before the session ends.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_STATE_DIR",
    kind: "setting",
    owner: "Sessions",
    default: "~/.loki",
    changes:
      "Where the runner writes which sessions ended, were stopped or were warned. The tests point it at a folder of their own.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_TELEGRAM_CHAT_ID",
    kind: "setting",
    owner: "Notifications",
    default: "unset: every Telegram send is blocked",
    changes: "The operator's own Telegram chat, the only place Loki may send a Telegram message.",
    turnedOnBy: "operator",
    aliased: true,
  },
  {
    name: "LOKI_TOOL_LOOP",
    kind: "switch",
    owner: "Chat",
    default: "on",
    changes:
      "When set to 0, Loki's chat answers without its tool loop, even for a signed-in person with a usable model.",
    turnedOnBy: "operator",
    onWhen: { isNot: "0" },
  },
  {
    name: "LOKI_TOOL_UPDATES",
    kind: "setting",
    owner: "Machines",
    default: "on",
    changes:
      "Whether the cloud builder runs its AI tools' own updates once a day, when no session needs the tool. off leaves the versions as they are.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_TURN_PASS",
    kind: "secret",
    owner: "Machines",
    default: "unset: a TURN relay, when one is set, is used without a password",
    changes: "The password for the optional TURN relay named by LOKI_TURN_URL.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_TURN_URL",
    kind: "setting",
    owner: "Machines",
    default: "unset: live view uses STUN only, and a failed direct path says so",
    changes:
      "An optional TURN relay for live view and control when a direct path cannot be opened. Loki does not provide a paid relay.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_TURN_SECRET",
    kind: "secret",
    owner: "Machines",
    default: "unset: a TURN relay uses the fixed user name and password, when those are set",
    changes:
      "Shared secret for short-lived TURN user names and passwords. Loki mints a credential that expires; the secret itself is not sent to the browser.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_TURN_USER",
    kind: "setting",
    owner: "Machines",
    default: "unset: a TURN relay, when one is set, is used without a user name",
    changes: "The user name for the optional TURN relay named by LOKI_TURN_URL.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_WORKFLOW_OWNER",
    kind: "setting",
    owner: "Sites",
    default: "bitbaum",
    changes: "The GitHub owner whose shared workflows a new site's deploy uses.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_WORKTREES_ROOT",
    kind: "setting",
    owner: "Dispatch",
    default: ".loki/worktrees in the home directory",
    changes: "The folder run worktrees are created in.",
    turnedOnBy: "operator",
  },
  {
    name: "LOKI_WORKTREE_DISPATCH",
    kind: "switch",
    owner: "Dispatch",
    default: "off",
    changes: "Gives each run its own git worktree instead of the project's one checkout.",
    turnedOnBy: "operator",
    onWhen: { is: "true" },
  },
] as const satisfies readonly Flag[];

export type FlagName = (typeof FLAGS)[number]["name"];

const BY_NAME: ReadonlyMap<string, Flag> = new Map(FLAGS.map((flag) => [flag.name, flag]));

/** The entry for a name, or undefined when the name is not registered. */
export function flagByName(name: string): Flag | undefined {
  return BY_NAME.get(name);
}

/** The PRD 12.3 switches: only the owner turns these on. */
export const GUARDED_FLAGS: readonly Flag[] = FLAGS.filter((flag: Flag) => flag.guarded === true);

export type FlagState = {
  name: string;
  kind: FlagKind;
  /** A non-empty value is present. */
  set: boolean;
  /** Switches: whether the reading code would take it as on. Null otherwise. */
  on: boolean | null;
};

type FlagEnv = Record<string, string | undefined>;

function rawValue(flag: Flag, env: FlagEnv): string | undefined {
  if (!flag.aliased) return env[flag.name];
  const key = flag.name.slice("LOKI_".length);
  return env[`APP_${key}`] ?? env[flag.name];
}

function switchIsOn(when: FlagOnWhen, raw: string | undefined): boolean {
  let value = raw ?? "";
  if (when.trim) value = value.trim();
  if (when.lower) value = value.toLowerCase();
  return "is" in when ? value === when.is : value !== when.isNot;
}

/**
 * The state of one flag in the given environment. Pure. It never returns a
 * value, for any kind: only whether one is set and, for a switch, whether it
 * reads as on. A switch with no `onWhen` reads as off.
 */
export function flagState(name: string, env: FlagEnv = process.env): FlagState {
  const flag = flagByName(name);
  if (!flag) throw new Error(`${name} is not in the flag registry (src/config/flags.ts)`);
  const raw = rawValue(flag, env);
  const set = raw !== undefined && raw.trim() !== "";
  const on = flag.kind === "switch" ? (flag.onWhen ? switchIsOn(flag.onWhen, raw) : false) : null;
  return { name: flag.name, kind: flag.kind, set, on };
}

/** The sign-ups row: Business has its own switch, so its state is asked of the door. */
export const SIGNUPS_FLAG = "LOKI_SIGNUPS_OPEN";
