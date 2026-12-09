/**
 * Which models Claude Code can be started with, read from the CLI itself.
 *
 * `claude --help` names the aliases it resolves to the newest model of each
 * family ("Use an alias for the latest model (e.g. 'fable', 'opus', or
 * 'sonnet')"). The runner reads that once and reports it, so a new family is
 * offered the day the CLI knows it, and one the CLI dropped is not.
 *
 * A session is given its model at spawn (`claude --model <alias>`), never by
 * typing `/model` into it: `/model` rewrites the default in the shared
 * ~/.claude/settings.json, and every other session on the builder then starts
 * on whatever the last one asked for.
 *
 * Pure: no fs, no child process. The runner does the reading.
 */

/** Most capable first. Only an order: what exists is the CLI's to say. */
export const CLAUDE_MODEL_RANK = ["fable", "opus", "sonnet", "haiku"] as const;

/**
 * What an unpinned owner session starts on (lib/session-model). Sonnet: the
 * fleet's rule is Sonnet unless a task asks for more, and a spent Fable or
 * Opus limit must not stop work nobody asked to run on them (DLE-27).
 */
export const DEFAULT_CLAUDE_MODEL = "sonnet";

/** Used when the CLI's help could not be read. */
export const CLAUDE_MODEL_FALLBACK: readonly string[] = ["opus", "sonnet", "haiku"];

/** The aliases named in `claude --help`'s --model entry, most capable first. */
export function parseClaudeModelAliases(help: string | null | undefined): string[] {
  if (!help) return [];
  const at = help.search(/^\s*--model\b/m);
  if (at === -1) return [];
  // The entry runs to the next option line.
  const rest = help.slice(at + 1);
  const end = rest.search(/\n\s*-{1,2}[a-z]/);
  const entry = (end === -1 ? rest : rest.slice(0, end)).replace(/\s+/g, " ");
  const found = [...entry.matchAll(/'([a-z][a-z0-9-]{1,30})'/g)].map((m) => m[1]!);
  return rankClaudeModels([...new Set(found)]);
}

/** Known families first, in rank order; anything new after them, as listed. */
export function rankClaudeModels(aliases: readonly string[]): string[] {
  const rank = (a: string) => {
    const i = (CLAUDE_MODEL_RANK as readonly string[]).indexOf(a);
    return i === -1 ? CLAUDE_MODEL_RANK.length : i;
  };
  return [...aliases].sort((a, b) => rank(a) - rank(b));
}

/** The most capable model this builder's CLI offers. */
export function strongestClaudeModel(aliases: readonly string[] | null | undefined): string {
  const ranked = rankClaudeModels(aliases?.length ? aliases : CLAUDE_MODEL_FALLBACK);
  return ranked[0] ?? "opus";
}

/**
 * A value safe to hand `claude --model`, or null. An alias, or a full model
 * name; anything else (another provider's model stored on the project, a
 * sentence) is dropped so the session starts on the default instead of
 * failing at launch.
 */
export function claudeModelArg(model: string | null | undefined): string | null {
  const m = model?.trim().toLowerCase();
  if (!m) return null;
  if (/^(?:fable|opus|sonnet|haiku)(?:\[1m\])?$/.test(m)) return m;
  if (/^claude-[a-z0-9.-]{3,60}(?:\[1m\])?$/.test(m)) return m;
  return null;
}

/**
 * "fable", "opus[1m]", "claude-opus-5-5" → "opus"; anything else → null.
 * Lives with the other pure model readers so a name check does not import
 * the limit-fallback module. That module dynamically loads the retry path,
 * and the desktop bundle would then try to pack Playwright.
 */
export function claudeModelFamily(model: string | null | undefined): string | null {
  const m = model?.trim().toLowerCase();
  if (!m) return null;
  return /(?:^|-)(fable|mythos|opus|sonnet|haiku)(?:$|[-[])/.exec(m)?.[1] ?? null;
}

/** A session's display name for `claude --name`: one short readable line. */
export function sessionNameArg(name: string | null | undefined): string | null {
  const n = name
    ?.replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!n) return null;
  return n.length > 60 ? `${n.slice(0, 59).trimEnd()}…` : n;
}
