/**
 * Commands an AI tool does not know on the machine it runs on (R62): it
 * refused them, or its own command list for that version does not have them.
 * Loki neither offers nor types those again, and uses the tool's other name
 * for the same thing when it has one (config/agent-commands).
 *
 * `noteUnknownCommands` is called by the page with what the session's machine
 * reported, so every place that offers a command agrees. Client-safe.
 */
const here = new Map<string, ReadonlySet<string>>();

export function noteUnknownCommands(
  agent: string | null | undefined,
  commands: readonly string[] | null | undefined,
): void {
  if (agent) here.set(agent, new Set(commands ?? []));
}

/** "/model opus" is known by its first word. */
export const commandName = (text: string): string => text.trim().split(/\s+/)[0]!.toLowerCase();

export function isUnknownHere(agent: string, text: string): boolean {
  return here.get(agent)?.has(commandName(text)) ?? false;
}

/** How each tool says it: at the start of a line, nothing before it but its
 *  own mark. An agent writing about an unknown command is not one. */
const REFUSED =
  /^[\s│┃■●⏺•✗×⎿!-]*(?:Unknown|Unrecognized) (?:slash )?command:?\s*["'`]?(\/?[a-z][\w-]*)/gim;

/** The commands a screen's last lines say the tool does not know. */
export function refusedCommands(screen: string): string[] {
  const out = new Set<string>();
  for (const m of screen.matchAll(REFUSED)) {
    const name = m[1]!.toLowerCase();
    out.add(name.startsWith("/") ? name : `/${name}`);
  }
  return [...out];
}
