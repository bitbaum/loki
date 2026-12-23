/**
 * What a session's own screen asks, and the answers it offers (R56), so it can
 * be answered from the Inbox. Read off the screen when someone looks, never
 * stored. Pure.
 */
import { screenLines } from "@/lib/run-progress";

export type SessionChoice = {
  label: string;
  /** What is typed for it: the tool's own shortcut, else the line's number. */
  keys: string;
};
export type SessionQuestion = {
  /** The lines above the choices, the last one closest to them. */
  lines: string[];
  choices: SessionChoice[];
};

const CHOICE = /^(?:[●›>❯○*]\s*)?(\d)[.)]\s+(\S.*)$/;
const LINES = 8;

export function sessionQuestion(screen: string): SessionQuestion | null {
  const found = lastMenu(screen);
  // A numbered list in an answer is not a question: the tool's own choices are
  // the last thing on its screen, under a line that asks.
  if (!found || !found.lines.some((l) => ASKS.test(l))) return null;
  return found;
}

/** The entry of a tool's own list that is `wanted` ("gpt-6-terra", "medium"). */
export function menuChoice(screen: string, wanted: string): SessionChoice | null {
  const word = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
  const want = word(wanted);
  return (
    lastMenu(screen)?.choices.find((c) => {
      const label = word(c.label);
      return label === want || label.startsWith(`${want}-`);
    }) ?? null
  );
}

const ASKS = /\?\s*$|^(?:allow|approve|do you|would you|run|permission)/i;

/** The numbered list at the bottom of the screen, with the lines above it. */
function lastMenu(screen: string): SessionQuestion | null {
  const lines = screenLines(screen).slice(-40);
  // The last list on the screen that starts at 1 and counts up.
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.match(CHOICE)?.[1] === "1") {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  const choices: SessionChoice[] = [];
  let end = start;
  for (let i = start; i < lines.length; i++) {
    const m = lines[i]!.match(CHOICE);
    if (m && Number(m[1]) === choices.length + 1) {
      const shortcut = m[2]!.match(/\((y|n|a|p|d|esc)\)\s*$/i)?.[1]?.toLowerCase();
      choices.push({
        label: m[2]!.replace(/\s*\((?:y|n|a|p|d|esc|shift\+tab)\)\s*$/i, ""),
        keys: shortcut === "esc" ? "\x1b" : (shortcut ?? m[1]!),
      });
      end = i;
    }
  }
  if (choices.length < 2 || lines.length - 1 - end > 4) return null;
  return { lines: lines.slice(Math.max(0, start - LINES), start), choices };
}

/** The same question, so an answer never lands on another one. */
export function sameQuestion(a: SessionQuestion | null, b: SessionQuestion | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
