/**
 * The agent CLIs' own commands — what a person types INTO the terminal to sign
 * the agent in, change its model, or give it room to keep going.
 *
 * Loki used to know none of these. A session that printed "Please run /login"
 * got a summary saying "the agent is waiting on you" and three chips that sent
 * prose tasks, and a person who wanted Opus instead of the current model had no
 * way to learn that the answer is `/model opus` (operator, 2026-10-12: "when the
 * user looks at this terminal, the user doesn't know what to do"). Every place
 * that offers a command — the chips under the screen, the Loki panel's list,
 * the summary prompt — reads this list, so they cannot disagree.
 *
 * A command is typed as keystrokes, never sent as a task: the inject path wraps
 * text in project context, and `/model opus` inside a paragraph is a sentence
 * about a model, not a command (lib/terminal-commands).
 *
 * Only commands each CLI actually ships. An agent with no entry gets no
 * command help, which is honest; a guessed command that prints "unknown
 * command" in front of someone who is already lost is worse than nothing.
 */
import type { AdapterId } from "@/lib/orchestration/contract";

export type AgentCommandKind =
  "login" | "model" | "effort" | "usage" | "compact" | "clear" | "status" | "help";

export type AgentCommand = {
  /** What it does, for the situations the screen detectors recognise. */
  kind: AgentCommandKind;
  /** Exactly what is typed. Enter is added when it is sent. */
  text: string;
  /** The button's words — what the person gets, not the syntax. */
  label: string;
  /** One line on when to use it. */
  hint: string;
};

const CLAUDE: readonly AgentCommand[] = [
  {
    kind: "login",
    text: "/login",
    label: "Sign in",
    hint: "Signs the agent in to its account. It prints a link; open it, approve, and paste the code back if it asks.",
  },
  {
    kind: "model",
    text: "/model",
    label: "Choose a model",
    hint: "Opens the list of models. Move with the arrow keys, then Enter.",
  },
  // The families, by the aliases Claude Code itself resolves to the newest
  // model of each — so "Opus" means the latest Opus without this list
  // changing when a version ships. The VERSION is never written here: the
  // session sheet names it from Claude Code's own "Set model to Opus 5.5".
  // A family an account cannot use is refused by Claude Code in its own
  // words, and the sheet shows that refusal. Most capable first.
  {
    kind: "model",
    text: "/model fable",
    label: "Use Fable",
    hint: "The most capable model, where your account has it. The slowest, and uses the most of your plan.",
  },
  {
    kind: "model",
    text: "/model opus",
    label: "Use Opus",
    hint: "Very capable, for hard problems and planning. Slower, and uses more of your plan than Sonnet.",
  },
  {
    kind: "model",
    text: "/model sonnet",
    label: "Use Sonnet",
    hint: "The everyday model: fast and capable.",
  },
  {
    kind: "model",
    text: "/model haiku",
    label: "Use Haiku",
    hint: "The quickest and lightest, for small tasks.",
  },
  {
    kind: "effort",
    text: "/effort",
    label: "Set how hard it thinks",
    hint: "Opens the effort levels. Higher thinks longer before answering: slower, and better for planning and analysis.",
  },
  // Claude Code names this itself when a plan limit stops it ("You've
  // reached your Fable limit. Run /usage-credits to continue or switch
  // models with /model."), so it is offered then, beside the other models.
  {
    kind: "usage",
    text: "/usage-credits",
    label: "Continue with usage credits",
    hint: "After a usage limit: keep going on the same model, paid from your account's usage credits.",
  },
  {
    kind: "compact",
    text: "/compact",
    label: "Free up memory",
    hint: "Condenses the conversation so far, so a long session can keep going. Nothing in the code changes.",
  },
  {
    kind: "clear",
    text: "/clear",
    label: "Start a fresh conversation",
    hint: "The agent forgets this conversation. The code stays exactly as it is.",
  },
  {
    kind: "status",
    text: "/status",
    label: "Show account and model",
    hint: "Which account it is signed in with and which model it is using.",
  },
  {
    kind: "help",
    text: "/help",
    label: "List every command",
    hint: "Everything this agent understands, printed in the terminal.",
  },
];

const CODEX: readonly AgentCommand[] = [
  {
    kind: "model",
    text: "/model",
    label: "Choose a model",
    hint: "Opens the list of models. Move with the arrow keys, then Enter.",
  },
  {
    kind: "compact",
    text: "/compact",
    label: "Free up memory",
    hint: "Condenses the conversation so far, so a long session can keep going.",
  },
  {
    kind: "clear",
    text: "/new",
    label: "Start a fresh conversation",
    hint: "The agent forgets this conversation. The code stays exactly as it is.",
  },
  {
    kind: "effort",
    text: "/effort",
    label: "Choose effort",
    hint: "How long Codex thinks before it acts.",
  },
  {
    kind: "status",
    text: "/status",
    label: "Show account and model",
    hint: "Which account and model this session is using.",
  },
  {
    kind: "status",
    text: "/permissions",
    label: "Show access",
    hint: "The permission level this Codex session is running with.",
  },
];

const GEMINI: readonly AgentCommand[] = [
  {
    kind: "login",
    text: "/auth",
    label: "Sign in",
    hint: "Chooses how the agent signs in, then walks you through it.",
  },
  {
    kind: "model",
    text: "/model",
    label: "Choose a model",
    hint: "Opens the list of models. Move with the arrow keys, then Enter.",
  },
  {
    kind: "compact",
    text: "/compress",
    label: "Free up memory",
    hint: "Condenses the conversation so far, so a long session can keep going.",
  },
  {
    kind: "clear",
    text: "/clear",
    label: "Start a fresh conversation",
    hint: "The agent forgets this conversation. The code stays exactly as it is.",
  },
  {
    kind: "help",
    text: "/help",
    label: "List every command",
    hint: "Everything this agent understands, printed in the terminal.",
  },
];

export const AGENT_COMMANDS: Partial<Record<AdapterId, readonly AgentCommand[]>> = {
  claude: CLAUDE,
  codex: CODEX,
  gemini: GEMINI,
};

/** The commands the agent running in a tab understands; empty when unknown. */
export function commandsFor(agent: string | null | undefined): readonly AgentCommand[] {
  if (!agent) return [];
  return AGENT_COMMANDS[agent as AdapterId] ?? [];
}

/** The first command of a kind — the one to offer when the screen calls for it. */
export function commandOfKind(
  agent: string | null | undefined,
  kind: AgentCommandKind,
): AgentCommand | null {
  return commandsFor(agent).find((c) => c.kind === kind) ?? null;
}

/**
 * Claude Code's permission modes, in words a person can act on. The id is
 * what Claude Code records on each message (`permissionMode`); the label is
 * the chip; `means` is what it does to the next step the agent takes.
 * "Auto" read as nothing to anyone who had not used Claude Code (operator,
 * 2026-10-15: "I don't know what that auto is").
 */
export const CLAUDE_MODES: Record<string, { label: string; means: string }> = {
  default: {
    label: "Ask first",
    means: "Asks you before it changes a file or runs a command.",
  },
  acceptEdits: {
    label: "Edits freely",
    means: "Changes files without asking; still asks before running other commands.",
  },
  plan: {
    label: "Plan only",
    means: "Reads and plans, and changes nothing until you approve the plan.",
  },
  auto: {
    label: "Auto",
    means: "Decides for itself which steps are safe and runs them without asking.",
  },
  bypassPermissions: {
    label: "No checks",
    means: "Runs everything without asking, including risky commands.",
  },
};

/**
 * Claude Code's effort levels, as it writes them on each answer in its log
 * (`effort`). Higher thinks longer before answering. A level this table does
 * not know is shown by its own name.
 */
export const CLAUDE_EFFORTS: Record<string, string> = {
  low: "Low effort",
  medium: "Medium effort",
  high: "High effort",
  xhigh: "Extra-high effort",
  max: "Max effort",
};

/**
 * Each effort level as a choice: a label short enough for an equal cell in a
 * phone's row ("X-high", not "Extra-high", which left "Max" alone on a second
 * line), and what picking it does — the sheet listed the five levels with no
 * reason to prefer one (owner, 2026-10-19). In the order Claude Code ranks them.
 */
export const CLAUDE_EFFORT_CHOICES: readonly { id: string; label: string; means: string }[] = [
  {
    id: "low",
    label: "Low",
    means:
      "Answers quickly with little thinking. For small, clear changes; uses the least of your plan.",
  },
  {
    id: "medium",
    label: "Medium",
    means: "Thinks briefly first. For everyday changes.",
  },
  {
    id: "high",
    label: "High",
    means: "Thinks a problem through before acting. For most building and planning.",
  },
  {
    id: "xhigh",
    label: "X-high",
    means: "Thinks longer. For hard bugs and changes across many files; slower.",
  },
  {
    id: "max",
    label: "Max",
    means:
      "Thinks as long as it needs. For the hardest problems; the slowest, and uses the most of your plan.",
  },
];

/** The modes a person can switch between with Shift+Tab, in the sheet's order.
 *  "No checks" is offered only when the session already runs in it: Claude
 *  Code adds it to the cycle only when launched to allow it. */
export const CLAUDE_MODE_CHOICES = ["default", "acceptEdits", "plan", "auto"] as const;
