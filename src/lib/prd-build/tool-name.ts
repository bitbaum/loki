/**
 * An AI tool by the name a person reads ("Claude Code"), from the id a run
 * stores ("claude"). The watchdog's sentences are read in Activity, in the
 * Inbox and on the PRD page; they wrote the raw id ("resumed on claude on
 * Loki Cloud", seen in the running app on 11 Dec 2026).
 *
 * A name that is already a name, or an id nobody knows, is returned as given:
 * nothing is invented.
 */
import { PROVIDERS } from "@/lib/agents/provider-inventory";

const NAMES: Record<string, string> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id.toLowerCase(), p.label]),
);

export function aiToolName(idOrName: string): string {
  return NAMES[idOrName.trim().toLowerCase()] ?? idOrName;
}
