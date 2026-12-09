/**
 * Which model a new agent session starts on, and what it is called.
 *
 * The model is given to the CLI at spawn (`claude --model`), so every session
 * Loki starts says what it runs on instead of inheriting whatever the last
 * `/model` left in the builder's shared settings.
 *
 * Order: what the caller asked for, then the project's stored choice, then —
 * for the owner's own asks — Sonnet, named at spawn (lib/agents/claude-models
 * DEFAULT_CLAUDE_MODEL). Anyone else keeps the CLI's default: their plan,
 * their choice.
 *
 * The owner's default was the strongest model the CLI offers (2026-12-05).
 * On 2026-12-07 that was Fable, Fable's weekly limit was spent, and every
 * owner inject nobody had pinned to a model was refused at its first prompt
 * (Solon 11:41, DLE-27). The fleet rule is Sonnet unless a task asks for
 * more, so Sonnet is the default and Opus/Fable are asked for by name
 * (`model` on /api/inject). LOKI_OWNER_DEFAULT_MODEL overrides it: an alias
 * ("opus"), or "strongest" for the old behaviour.
 *
 * A run whose model was NOT asked for that hits a usage limit is sent again
 * once on Sonnet (lib/model-limit-fallback); an asked-for one is refused
 * with the limit named, never switched behind the caller's back.
 */
import {
  claudeModelArg,
  DEFAULT_CLAUDE_MODEL,
  sessionNameArg,
  strongestClaudeModel,
} from "@/lib/agents/claude-models";
import { claudeModelFamily } from "@/lib/model-limit-fallback";

/**
 * A model name belongs to one engine. Handing Claude's name to Codex (or
 * the reverse) makes the incoming CLI refuse the launch. Unknown names are
 * dropped so the CLI starts on its own default.
 */
const MODEL_OWNER: ReadonlyArray<{ owner: string; test: RegExp }> = [
  { owner: "codex", test: /^(?:gpt|o1|o3|o4)(?:-|$)/i },
  { owner: "gemini", test: /^gemini(?:-|$)/i },
  { owner: "grok", test: /^grok(?:-|$)/i },
];

export function modelForAdapter(
  adapter: string | null | undefined,
  model: string | null | undefined,
): string | undefined {
  const trimmed = model?.trim();
  if (!trimmed) return undefined;
  const id = (adapter ?? "").trim().toLowerCase();
  if (!id || id === "claude") return claudeModelArg(trimmed) ?? undefined;
  if (claudeModelFamily(trimmed) || claudeModelArg(trimmed)) return undefined;
  const owned = MODEL_OWNER.find((row) => row.test.test(trimmed));
  if (owned && owned.owner !== id) return undefined;
  return trimmed;
}

export type SessionModelSource = "asked" | "project" | "owner-default" | "cli-default";

/**
 * The model an owner's unpinned Claude session starts on. Pure: `env` is
 * LOKI_OWNER_DEFAULT_MODEL. Unset or unusable → Sonnet.
 */
export function ownerDefaultClaudeModel(
  cliModels: readonly string[] | null | undefined,
  env: string | null | undefined = process.env.LOKI_OWNER_DEFAULT_MODEL,
): string {
  const wanted = env?.trim().toLowerCase();
  if (wanted === "strongest") return strongestClaudeModel(cliModels);
  return claudeModelArg(wanted) ?? DEFAULT_CLAUDE_MODEL;
}

/** Pure: the model and why. `cliModels` is what the builder's CLI reported. */
export function chooseSessionModel(input: {
  adapter: string;
  asked?: string | null;
  projectPref?: string | null;
  isOwner: boolean;
  cliModels?: readonly string[] | null;
  /** LOKI_OWNER_DEFAULT_MODEL, passed in so the choice stays pure. */
  ownerDefault?: string | null;
}): { model: string | undefined; source: SessionModelSource } {
  const usable = (m: string | null | undefined) => modelForAdapter(input.adapter, m);
  const asked = usable(input.asked);
  if (asked) return { model: asked, source: "asked" };
  const project = usable(input.projectPref);
  if (project) return { model: project, source: "project" };
  if (input.adapter === "claude" && input.isOwner) {
    return {
      model: ownerDefaultClaudeModel(input.cliModels, input.ownerDefault),
      source: "owner-default",
    };
  }
  return { model: undefined, source: "cli-default" };
}

/** The models a builder's Claude CLI offers, most capable first. */
export function claudeModelsOf(
  snapshots: ReadonlyArray<{
    channel: string;
    providerInventory?: ReadonlyArray<{ id: string; models?: string[] }> | null;
  }>,
  channel?: string | null,
): string[] {
  const ordered = channel
    ? [...snapshots].sort((a, b) => Number(b.channel === channel) - Number(a.channel === channel))
    : snapshots;
  for (const snap of ordered) {
    const models = snap.providerInventory?.find((p) => p.id === "claude")?.models;
    if (models?.length) return models;
  }
  return [];
}

/** The model for a session this account starts now (reads the database). */
export async function sessionModelFor(
  userId: string,
  input: {
    adapter: string;
    asked?: string | null;
    projectPref?: string | null;
    channel?: string | null;
  },
): Promise<{ model: string | undefined; source: SessionModelSource }> {
  const first = chooseSessionModel({ ...input, isOwner: false });
  if (first.model || input.adapter !== "claude") return first;
  const { isFleetInfrastructureAllowed } = await import("@/lib/execution-access");
  if (!(await isFleetInfrastructureAllowed(userId).catch(() => false))) return first;
  const { getRuntimeSnapshots } = await import("@/db/queries/runtime-snapshots");
  const snapshots = await getRuntimeSnapshots(userId).catch(() => []);
  return chooseSessionModel({
    ...input,
    isOwner: true,
    cliModels: claudeModelsOf(snapshots, input.channel),
  });
}

/**
 * A session's title: what its tab and the CLI's own header say. The caller's
 * words when it gave some (`title`, or the older `name`); otherwise the
 * request itself, cut to a line — never the tab's id ("Heidi~8ff7d94e").
 */
export function sessionTitleFor(input: {
  title?: string | null;
  request?: string | null;
}): string | undefined {
  const given = sessionNameArg(input.title);
  if (given) return given;
  const firstLine = input.request
    ?.split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^(?:#|<|\[|NOTE:|This is a one-off session)/i.test(l));
  return sessionNameArg(firstLine) ?? undefined;
}
