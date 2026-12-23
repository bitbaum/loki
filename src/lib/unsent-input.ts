/**
 * Whether words stand unsent in an AI tool's input line, from the keys that
 * went into the session. Loki types a command there only when none do. Text
 * taken back one letter at a time still counts: the careful side. Pure.
 */
const PASTE = /\x1b\[200~[\s\S]*?\x1b\[201~/g;
const SEQUENCE = /\x1b(?:\[[0-9:;<=>?]*[ -/]*[@-~]|O[\s\S]|[\s\S])?/g;

export function unsentAfter(before: boolean, keys: string): boolean {
  // Pasted text is words, its line ends included; an arrow or Esc is not.
  const typed = keys.replace(PASTE, "x").replace(SEQUENCE, "");
  // Enter sends the line; Ctrl+C and Ctrl+U empty it.
  const cleared = Math.max(...["\r", "\x03", "\x15"].map((key) => typed.lastIndexOf(key)));
  const rest = typed.slice(cleared + 1).replace(/[\x00-\x1f\x7f]/g, "");
  return rest.length > 0 || (cleared < 0 && before);
}
