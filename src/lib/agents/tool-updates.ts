/**
 * Keeping a machine's AI tools up to date without disturbing work (R137.5).
 *
 * Each tool updates itself with its own command. Loki runs that command when
 * no session of the tool is working; a tool that is replaced in place (Codex,
 * Cursor) also waits until none is open, and a tool that keeps its versions
 * side by side (Claude Code) never loses one an open session may be running.
 * The tool's own updater inside a session is off meanwhile, so nothing
 * changes under a working session. Pure; desktop/src/main/tool-updates acts.
 */
import { TOOL_KNOWLEDGE } from "@/config/agent-commands";
import { formatCalendarDate } from "@/lib/dates";
import type { AdapterId } from "@/lib/orchestration/contract";
import { sealedSessions } from "@/lib/command-guard";
import { modelLabel } from "@/lib/claude-transcript";

export type ToolUpdate = {
  /** When Loki last ran the tool's update (ISO); null: not yet. */
  at: string | null;
  /** The version before, when the run changed it. */
  from: string | null;
  ok: boolean;
  /** Why it has not run now, in words; null when nothing holds it. */
  waits: string | null;
  /** A newer version that is there and cannot start, and why (R137.9). */
  setAside?: { version: string; why: string } | null;
};

export const TOOL_UPDATE_EVERY_MS = 24 * 60 * 60_000;
/** After one that failed. */
const RETRY_MS = 3 * 60 * 60_000;

/** Tools with an update command of their own; the value: versions kept side by side. */
const UPDATABLE: Record<string, { sideBySide: boolean }> = {
  claude: { sideBySide: true },
  codex: { sideBySide: false },
  cursor: { sideBySide: false },
};

export function toolUpdatesOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.LOKI_TOOL_UPDATES ?? "").trim().toLowerCase() !== "off";
}

/** Loki updates the tools itself, so their own updaters stay off inside its
 *  sessions: one that ran there left a file no other session could start. */
export function lokiUpdatesTools(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.DISABLE_AUTOUPDATER) || (sealedSessions(env) && toolUpdatesOn(env));
}

export type ToolUpdatePlan = { kind: "run" } | { kind: "leave" } | { kind: "wait"; why: string };

export function planToolUpdate(input: {
  id: string;
  installed: boolean;
  /** This tool's sessions on the machine, Loki's or not. */
  sessions: ReadonlyArray<{ state: string }>;
  last: Pick<ToolUpdate, "at" | "ok"> | null;
  now: number;
}): ToolUpdatePlan {
  const tool = UPDATABLE[input.id];
  if (!tool || !input.installed) return { kind: "leave" };
  const since = input.last?.at ? input.now - Date.parse(input.last.at) : Infinity;
  if (since < (input.last?.ok ? TOOL_UPDATE_EVERY_MS : RETRY_MS)) return { kind: "leave" };
  const open = input.sessions.filter((s) => s.state !== "ended");
  // A state nobody could read may be work.
  const busy = open.filter((s) => s.state === "working" || s.state === "unknown").length;
  const holding = tool.sideBySide ? busy : open.length;
  if (!holding) return { kind: "run" };
  const s = holding === 1 ? "session" : "sessions";
  return {
    kind: "wait",
    why: tool.sideBySide ? `${holding} ${s} working` : `${holding} ${s} open`,
  };
}

export function sanitizeToolUpdate(raw: unknown): ToolUpdate | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const at = typeof r.at === "string" && Number.isFinite(Date.parse(r.at)) ? r.at : null;
  const aside = r.setAside as Record<string, unknown> | null | undefined;
  return {
    ...(typeof aside?.version === "string" && typeof aside.why === "string"
      ? { setAside: { version: aside.version.slice(0, 40), why: aside.why.slice(0, 120) } }
      : {}),
    at: at ? new Date(at).toISOString() : null,
    from: typeof r.from === "string" ? r.from.slice(0, 80) : null,
    ok: r.ok === true,
    waits: typeof r.waits === "string" ? r.waits.slice(0, 80) : null,
  };
}

/** "2.1.356 (Claude Code)", "codex-cli 0.98.0" → the number alone. */
export function plainVersion(version: string | null | undefined): string | null {
  return version?.match(/\d+(?:\.\d+)+(?:-[a-z0-9.]+)?/i)?.[0] ?? null;
}

/** Where Loki has this tool's commands from, and whether that is this version
 *  (R62). Null for a tool Loki has no commands for. */
export function toolCommandsLine(
  entry: {
    id: string;
    version: string | null;
    commands?: { unknown: string[]; listed: boolean };
  } | null,
): string | null {
  const known = entry ? TOOL_KNOWLEDGE[entry.id as AdapterId] : undefined;
  const version = plainVersion(entry?.version);
  if (!entry || !known || !version) return null;
  const unknown = entry.commands?.unknown ?? [];
  const checked = entry.commands?.listed
    ? "Commands checked against this version's own list"
    : version === known.version
      ? `Commands checked on ${formatCalendarDate(known.checkedOn)} for this version`
      : `Loki last checked its commands on version ${known.version}, and this machine has ${version}. If one is refused, Loki stops using it`;
  return unknown.length ? `${checked}. Not in it: ${unknown.join(", ")}` : checked;
}

/** "Version 2.1.356, updated 22 Dec, 18:57". Null when the machine did not say. */
export function toolVersionLine(
  entry: { version: string | null; update?: ToolUpdate | null } | null,
  when: (iso: string) => string,
): string | null {
  const version = plainVersion(entry?.version);
  if (!version) return null;
  const u = entry?.update;
  const from = plainVersion(u?.from);
  const said = !u
    ? null
    : u.waits
      ? `looks for a newer one when no session needs it (${u.waits})`
      : !u.at
        ? null
        : !u.ok
          ? `the update ${when(u.at)} did not work; Loki tries again`
          : from
            ? `updated from ${from} ${when(u.at)}`
            : `newest when looked at ${when(u.at)}`;
  const line = [`Version ${version}`, said].filter(Boolean).join(", ");
  return u?.setAside
    ? `${line}. ${u.setAside.version} can't start: ${u.setAside.why}; Loki uses ${version} until it does`
    : line;
}

const SHOWN = 6;

/** "Models: Opus 5.6, Sonnet 5.6". A bare family name is that family's newest. */
export function toolModelsLine(models: readonly string[] | undefined): string | null {
  if (!models?.length) return null;
  const names = [
    ...new Set(
      models.map((m) =>
        /^(opus|sonnet|haiku|fable)$/i.test(m)
          ? `newest ${m[0]!.toUpperCase()}${m.slice(1).toLowerCase()}`
          : modelLabel(m),
      ),
    ),
  ];
  const more = names.length - SHOWN;
  return `Models: ${names.slice(0, SHOWN).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}
