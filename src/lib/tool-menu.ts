/**
 * An AI tool's own list, as it stands on its screen (R57, R58, R86): the
 * models this account has, the effort levels, the permission profiles. Read
 * at the moment it is needed: entries move when the tool learns of a new
 * model, and Loki's own copy would be stale. Pure.
 */
import { PROMPT_ANSI_RE } from "@/lib/run-progress";
import { modelLabel } from "@/lib/claude-transcript";
import type { LaunchPermission } from "@/lib/permission-level";

export type ToolMenuEntry = {
  title: string;
  detail: string | null;
  /** What is in use now. */
  current: boolean;
};
export type ToolMenu = {
  /** The line over the entries: "Select Model and Effort". */
  title: string | null;
  entries: ToolMenuEntry[];
  /** The entry the tool's own marker stands on. */
  marked: number;
  /**
   * The list can apply an entry to this session alone. Without that key,
   * Codex writes a model picked here into its settings file, where it becomes
   * the default of every other session on the machine.
   */
  sessionOnly: boolean;
  /** Choosing here opens a further list (Codex: "Select Model and Effort"). */
  leadsOn: boolean;
  /** Entries below the last one shown. */
  more: boolean;
};

const ENTRY = /^\s*([›❯>●▶])?\s*(\d)[.)]\s+(\S.*)$/;
const BORDERS = /[─━│┃╭╮╰╯┌┐└┘├┤┬┴┼═║]/g;
const CURRENT = /\s*\((?:current|active)\)|\s*✔|\s*✓/i;

export function toolMenu(screen: string): ToolMenu | null {
  const lines = screen
    .replace(PROMPT_ANSI_RE, "")
    .split(/\r?\n|\r/)
    .map((l) => l.replace(BORDERS, " ").trimEnd())
    .filter((l) => l.trim());
  let first = -1;
  for (let i = lines.length - 1; i >= 0 && first < 0; i--)
    if (lines[i]!.match(ENTRY)?.[2] === "1") first = i;
  if (first < 0) return null;

  const entries: ToolMenuEntry[] = [];
  let marked = 0;
  let last = first;
  for (let i = first; i < lines.length; i++) {
    const m = lines[i]!.match(ENTRY);
    if (!m || Number(m[2]) !== entries.length + 1) continue;
    const [name, ...rest] = m[3]!.trim().split(/\s{2,}/);
    if (m[1]) marked = entries.length;
    entries.push({
      title: name!.replace(CURRENT, "").trim(),
      detail: rest.join(" ").trim() || null,
      current: CURRENT.test(name!),
    });
    last = i;
  }
  const below = lines.slice(last + 1);
  // Something was printed after it: that list is answered.
  if (entries.length < 2 || below.length > 4) return null;
  // A list in an answer has no line of keys under it.
  if (!below.some((l) => /\besc\b|\benter\b/i.test(l))) return null;
  const title = lines[first - 1]?.trim() ?? null;
  return {
    title,
    leadsOn: /\band effort\b/i.test(title ?? ""),
    entries,
    marked,
    sessionOnly: below.some((l) => /\bs\b[^·]*\bsession\b/i.test(l)),
    more: below.some((l) => /^\s*↓/.test(l)),
  };
}

const DOWN = "\x1b[B";
const UP = "\x1b[A";

/** The keys that choose an entry, for this session alone where the tool can. */
export function menuKeys(menu: ToolMenu, index: number): string[] {
  // An entry that opens a further list ("More reasoning…") is not a choice yet.
  if (!menu.sessionOnly || /(?:…|\.\.\.)$/.test(menu.entries[index]!.title))
    return [String(index + 1)];
  const steps = index - menu.marked;
  return [...Array.from({ length: Math.abs(steps) }, () => (steps > 0 ? DOWN : UP)), "s"];
}

/** Where `wanted` ("gpt-6.2-terra", "high") stands in the list; -1 when it does not. */
export function menuEntry(menu: ToolMenu, wanted: string): number {
  const word = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
  return menu.entries.findIndex(
    (e) => word(e.title.replace(/\s*\(default\)$/i, "")) === word(wanted),
  );
}

/** The same for a model, also when the list names it its own way: Claude Code
 *  writes "Sonnet 5.6" for `sonnet` and `claude-sonnet-5-6`. */
export function modelEntry(menu: ToolMenu, model: string): number {
  const exact = menuEntry(menu, model);
  if (exact >= 0) return exact;
  const named = menuEntry(menu, modelLabel(model));
  if (named >= 0 || !/^[a-z]+$/i.test(model)) return named;
  return menu.entries.findIndex(
    (e) => e.title.split(" ")[0]!.toLowerCase() === model.toLowerCase(),
  );
}

/** Codex's permission profiles in Loki's words, by what each writes into its log. */
const CODEX_PROFILES: Record<string, LaunchPermission> = {
  "read only": "ask",
  "ask for approval": "auto",
  "approve for me": "auto",
  "full access": "full",
};

export const profileLevel = (title: string): LaunchPermission | null =>
  CODEX_PROFILES[title.toLowerCase()] ?? null;
