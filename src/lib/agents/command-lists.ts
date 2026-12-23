/**
 * Which commands a tool really has on this machine (R62): read from the list
 * the installed version ships, and from what it refused on a session's
 * screen. Read-only: files of the tool, never a prompt to it.
 *
 * Gemini and Grok ship their command reference, Cursor its command table.
 * Claude Code and Codex ship neither in a readable form; for those only a
 * refusal counts. Runs on the runner.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { AGENT_COMMANDS } from "@/config/agent-commands";
import type { AdapterId } from "@/lib/orchestration/contract";
import { lokiStateFile } from "@/lib/agent-execution/state-dir";
import { commandName, refusedCommands } from "./unknown-commands";
import { plainVersion } from "./tool-updates";

/** Every name Loki may type for a tool, "/model" and not "/model opus". */
export function namesLokiTypes(agent: string): string[] {
  const all = (AGENT_COMMANDS[agent as AdapterId] ?? []).flatMap((c) => [
    c.text,
    ...(c.also ?? []),
  ]);
  return [...new Set(all.map(commandName))];
}

/** Headings such as "### `/new`" and the aliases named under them. */
export function commandsInReference(markdown: string): string[] {
  const names = new Set<string>();
  for (const line of markdown.split("\n")) {
    if (!/^#{2,4} .*`\//.test(line) && !/\balias(?:es)?\b/i.test(line)) continue;
    for (const m of line.matchAll(/`(\/[a-z][\w-]*)/gi)) names.add(m[1]!.toLowerCase());
  }
  return [...names];
}

/** `{id:"summarize",title:"Summarize",…,boostedAlts:["compress"]}`. */
export function commandsInTable(code: string): string[] {
  const names = new Set<string>();
  for (const m of code.matchAll(/\{id:"([a-z][a-z-]*)",title:"/g)) names.add(`/${m[1]}`);
  return [...names];
}

async function readList(agent: string, bin: string): Promise<string[] | null> {
  if (agent === "grok") {
    const file = join(homedir(), ".grok/docs/user-guide/04-slash-commands.md");
    return existsSync(file) ? commandsInReference(await readFile(file, "utf8")) : null;
  }
  const folder = dirname(realpathSync(bin));
  if (agent === "gemini") {
    const file = join(folder, "docs/reference/commands.md");
    return existsSync(file) ? commandsInReference(await readFile(file, "utf8")) : null;
  }
  if (agent === "cursor") {
    for (const name of await readdir(folder)) {
      if (!name.endsWith(".js")) continue;
      const code = await readFile(join(folder, name), "utf8");
      if (code.includes('{id:"model",title:"Model"')) return commandsInTable(code);
    }
  }
  return null;
}

/** A list shorter than this was not read right: it says nothing. */
const LIST_MIN = 8;
const lists = new Map<string, Promise<string[] | null>>();

/** The installed version's own list, read once per version; null when it has none. */
export async function toolCommandList(
  agent: string,
  bin: string | null,
  version: string | null,
): Promise<string[] | null> {
  if (!bin || !version) return null;
  const key = `${agent}@${version}`;
  if (!lists.has(key))
    lists.set(
      key,
      readList(agent, bin)
        .then((list) => (list && list.length >= LIST_MIN ? list : null))
        .catch(() => null),
    );
  return lists.get(key)!;
}

type Refusals = Record<string, string[]>;
const file = () => lokiStateFile("refused-commands.json");
const readRefusals = (): Refusals => {
  try {
    const raw = JSON.parse(readFileSync(file(), "utf8")) as unknown;
    return raw && typeof raw === "object" ? (raw as Refusals) : {};
  } catch {
    return {};
  }
};
const keyOf = (agent: string, version: string | null) =>
  `${agent}@${plainVersion(version) ?? "unknown"}`;

/** Keeps what a session's screen says its tool refused, per version: an
 *  update starts clean. Only commands Loki would type are kept. */
export function noteRefusals(agent: string, version: string | null, screen: string): void {
  const mine = new Set(namesLokiTypes(agent));
  const found = refusedCommands(screen).filter((c) => mine.has(c));
  if (!found.length) return;
  const all = readRefusals();
  const key = keyOf(agent, version);
  const next = [...new Set([...(all[key] ?? []), ...found])];
  if (next.length === (all[key] ?? []).length) return;
  try {
    writeFileSync(file(), JSON.stringify({ ...all, [key]: next }));
  } catch {
    /* it is refused and noted again next time */
  }
}

/** The commands Loki must not type for this tool here. The tool's own list
 *  wins over a refusal read off a screen. */
export function unknownCommands(
  agent: string,
  version: string | null,
  list: readonly string[] | null,
): string[] {
  const mine = namesLokiTypes(agent);
  if (list) return mine.filter((c) => !list.includes(c));
  const refused = readRefusals()[keyOf(agent, version)] ?? [];
  return mine.filter((c) => refused.includes(c));
}
