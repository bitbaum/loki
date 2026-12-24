/**
 * Which model names an AI tool can use at all (R34).
 *
 * A project keeps one stored model, so a name saved while it ran on one tool
 * can arrive at another. The tool's own list decides where there is one; these
 * families decide where there is none. One place, used by what a tool is
 * started with and by what the session is recorded and shown as. Pure.
 */

/** Claude Code's short names. No other tool knows them. */
const CLAUDE_ALIAS = /^(?:fable|opus|sonnet|haiku)(?:\[1m\])?$/i;

export const MODEL_FAMILY = {
  codex: /^(?:gpt-|o[0-9]|codex)/i,
  grok: /^grok/i,
  gemini: /^(?:gemini|gemma)-|^auto/i,
} as const;

/** Whether `model` can be this tool's, as far as its name tells. */
export function modelCanBe(tool: string, model: string): boolean {
  const family = (MODEL_FAMILY as Record<string, RegExp | undefined>)[tool];
  if (family) return family.test(model);
  // Cursor and the like run several labs' models under their full names.
  return tool === "claude" || !CLAUDE_ALIAS.test(model);
}

/**
 * The model to start and record for this tool, or undefined for its own
 * default. `listed` is what the tool on that machine says it has.
 */
export function modelOfTool(
  tool: string,
  model: string | null | undefined,
  listed?: readonly string[] | null,
): string | undefined {
  const m = model?.trim();
  if (!m) return undefined;
  return listed?.includes(m) || modelCanBe(tool, m) ? m : undefined;
}
