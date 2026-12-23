/**
 * Terminal use, taught as a person goes (redesign PRD 6.5.5, R61): one short
 * explanation of what is on the screen and what to press next. A tip never
 * covers the session, can be put away, and tips can be turned off.
 *
 * What to TYPE is lib/terminal-commands' to offer; this says what it means.
 * Pure: the screen, the AI tool and what was counted go in, one tip comes out.
 */
import { AGENT_COMMANDS, commandOfKind } from "@/config/agent-commands";
import type { AdapterId } from "@/lib/orchestration/contract";
import {
  LAUNCH_PERMISSION_CHOICES,
  launchPermissionsFor,
  type LaunchPermission,
} from "@/lib/permission-level";

export type TerminalTip = {
  /** Stable while the same thing is on the screen; what putting it away remembers. */
  id: string;
  title: string;
  body: string;
};

/** What a permission question is about, or null when none is on the screen. */
export type Approval = "edit" | "command";

const APPROVAL_RE =
  /(do you want to (?:proceed|make this edit|create|overwrite|allow)|would you like to (?:run|make|apply)|allow (?:this )?(?:command|execution|once)|apply this change\?|requires? approval|yes, and don['’]t ask again)/i;
const EDIT_RE =
  /(make this edit|want to (?:create|overwrite)|apply this change|edit file|the following edits)/i;
const UNKNOWN_COMMAND_RE =
  /(?:unknown|unrecognized|invalid) (?:slash )?command:?\s*["'`]?(\/?[\w:-]+)?/i;
const NOT_FOUND_RE = /(?:^|\s)([\w./-]+): (?:command )?not found\b/im;

const recentLines = (screen: readonly string[], n: number) =>
  screen.filter((l) => l.trim()).slice(-n);

export function approvalOn(screen: readonly string[]): Approval | null {
  const text = recentLines(screen, 15).join("\n");
  if (!APPROVAL_RE.test(text)) return null;
  return EDIT_RE.test(text) ? "edit" : "command";
}

/** Questions answered before Loki says there is a level that asks less. */
export const APPROVALS_BEFORE_ADVICE = 10;

const HOW_TO_CHANGE: Record<string, string> = {
  claude: "In Claude Code, press Shift+Tab until the bottom line says accept edits on.",
  codex: "In Codex, type /permissions and choose the level.",
  gemini: "In Gemini CLI, press Shift+Tab to accept edits by itself.",
};

/**
 * A level that would have asked less, when a person answered the same kind of
 * question many times. Loki only says so: the person changes the level.
 */
function levelTip(
  agent: string,
  permission: LaunchPermission | null,
  edits: number,
): TerminalTip | null {
  const how = HOW_TO_CHANGE[agent];
  if (!how || permission !== "ask" || edits < APPROVALS_BEFORE_ADVICE) return null;
  if (!launchPermissionsFor(agent).includes("auto")) return null;
  const { label, risk } = LAUNCH_PERMISSION_CHOICES.auto;
  return {
    id: `level:${agent}`,
    title: `You answered ${edits} questions about routine edits`,
    body: `“${label}” would let these run without asking. ${risk} ${how}`,
  };
}

export function terminalTip(input: {
  screen: readonly string[];
  agent: string | null;
  agentName: string;
  permission: LaunchPermission | null;
  /** Questions about edits this person answered in this AI tool so far. */
  edits: number;
}): TerminalTip | null {
  const { agent, agentName } = input;
  // A plain shell, or a tool Loki has no knowledge of, gets no guesses.
  if (!agent || !AGENT_COMMANDS[agent as keyof typeof AGENT_COMMANDS]) return null;

  const approval = approvalOn(input.screen);
  if (approval) {
    const many = levelTip(agent, input.permission, input.edits);
    if (many) return many;
    return {
      id: `approval:${approval}`,
      title:
        approval === "edit"
          ? `${agentName} asks before it changes a file`
          : `${agentName} asks before it runs a command`,
      body: "Yes allows this one. “Don't ask again” allows this kind until the session ends. No stops it, and you can say what to do instead. Nothing happens until you choose.",
    };
  }

  const text = recentLines(input.screen, 8).join("\n");
  const unknown = UNKNOWN_COMMAND_RE.exec(text);
  if (unknown) {
    const help = commandOfKind(agent, "help");
    // One Loki would have offered: say what it uses from now on.
    const name = unknown[1] ? `/${unknown[1].replace(/^\//, "")}`.toLowerCase() : null;
    const mine = (AGENT_COMMANDS[agent as AdapterId] ?? []).find((c) =>
      [c.text, ...(c.also ?? [])].includes(name ?? ""),
    );
    const other = mine && [mine.text, ...(mine.also ?? [])].find((t) => t !== name);
    if (mine)
      return {
        id: "unknown-command",
        title: `${agentName} does not know ${name}`,
        body: other
          ? `This version calls it something else. Loki stops using ${name} here and uses ${other} from now on.`
          : `This version does not have it. Loki stops offering ${name} here. Type / to see what ${agentName} has.`,
      };
    return {
      id: "unknown-command",
      title: `${agentName} does not know ${unknown[1]?.startsWith("/") ? unknown[1] : "that command"}`,
      body: `Each AI tool has its own commands. Type / to see the ones of ${agentName}${help ? `, or ${help.text} for all of them` : ""}. You can also just write what you want.`,
    };
  }
  const missing = NOT_FOUND_RE.exec(text);
  if (missing) {
    return {
      id: "not-found",
      title: `“${missing[1]!.slice(0, 40)}” is not installed on this machine`,
      body: `The command was looked for and is not there. You can ask ${agentName} to install it or to do it another way.`,
    };
  }
  return null;
}

/** What this person did with tips, kept on the device. */
export type TipMemory = {
  off: boolean;
  /** Ids put away. */
  seen: string[];
  /** Edit questions answered, by AI tool. */
  edits: Record<string, number>;
};
export const TIP_MEMORY_KEY = "loki:terminal-tips";
export const TIP_MEMORY_START: TipMemory = { off: false, seen: [], edits: {} };

export function readTipMemory(raw: string): TipMemory {
  const m = JSON.parse(raw) as Partial<TipMemory> | null;
  return {
    off: m?.off === true,
    seen: Array.isArray(m?.seen)
      ? m.seen.filter((s): s is string => typeof s === "string").slice(-50)
      : [],
    edits: Object.fromEntries(
      Object.entries(m?.edits ?? {}).filter(([, n]) => Number.isInteger(n) && n >= 0),
    ),
  };
}

/** One more edit question answered with this tool. */
export const countEdit = (m: TipMemory, agent: string): TipMemory => ({
  ...m,
  edits: { ...m.edits, [agent]: (m.edits[agent] ?? 0) + 1 },
});

/** Put a tip away. The level advice starts its count again. */
export const putAway = (m: TipMemory, tip: TerminalTip, agent: string): TipMemory =>
  tip.id.startsWith("level:")
    ? { ...m, edits: { ...m.edits, [agent]: 0 } }
    : { ...m, seen: [...new Set([...m.seen, tip.id])] };
