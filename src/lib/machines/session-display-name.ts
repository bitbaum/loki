/**
 * The name Compute shows for a session. The tab and the stored label are
 * often the same words (a census name copied into both, or a prompt used as
 * both the tab and `--name`). Showing both joined with a middle dot doubled
 * every title on the live list.
 */
import { readableTabName } from "@/components/terminal/terminal-tab-order";

const sameWords = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function sessionDisplayName(tab: string, label: string | null | undefined): string {
  const tabName = readableTabName(tab);
  const trimmed = label?.trim() || null;
  if (!trimmed) return tabName;
  if (sameWords(trimmed, tab) || sameWords(trimmed, tabName)) return tabName;
  return `${tabName} · ${trimmed}`;
}
