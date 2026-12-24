/**
 * A session's own /tmp, kept when its container goes (R67).
 *
 * The container is removed when it ends, and its /tmp went with it: on 21 Dec
 * 2026 an agent had put its working folder there and 18 files were lost when
 * the box was stopped for memory. With LOKI_SESSION_TMP=keep, /tmp is a podman
 * volume named after the session, so it is there again when the session goes on.
 *
 * A volume and not a folder of the home: podman makes it beside its containers,
 * so no path a session could swap for a link is ever mounted.
 */
import type { LaneExec } from "./lane-close";

const PREFIX = "loki-tmp-";
/** Kept this long after it was made; one in use is never removed. */
export const SESSION_TMP_KEEP_MS = 14 * 24 * 60 * 60_000;

export function keepsSessionTmp(env: Record<string, string | undefined> = process.env): boolean {
  return (env.LOKI_SESSION_TMP ?? "").trim().toLowerCase() === "keep";
}

export const sessionTmpVolume = (container: string) => `${PREFIX}${container}`;

/** From `podman volume ls --format json`: the ones past their time. Pure. */
export function oldSessionTmpVolumes(json: string, now: number): string[] {
  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return (rows as Array<{ Name?: unknown; CreatedAt?: unknown } | null>).flatMap((row) => {
    const name = row?.Name;
    const made = typeof row?.CreatedAt === "string" ? Date.parse(row.CreatedAt) : NaN;
    return typeof name === "string" && name.startsWith(PREFIX) && now - made > SESSION_TMP_KEEP_MS
      ? [name]
      : [];
  });
}

/** Remove the old ones. Without force: podman refuses a volume in use. */
export async function sweepSessionTmp(exec: LaneExec, now = Date.now()): Promise<void> {
  const listed = await exec("podman", ["volume", "ls", "--format", "json"], 10_000);
  if (!listed.ok) return;
  for (const name of oldSessionTmpVolumes(listed.stdout, now))
    await exec("podman", ["volume", "rm", name], 10_000);
}
