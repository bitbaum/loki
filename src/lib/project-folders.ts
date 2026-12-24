/**
 * Where a project's folder is, machine by machine. `user_projects.dir_path`
 * is one path on one machine; which one follows from the locus rule
 * (lib/execution-access). Read without it, a session that ran on a person's
 * computer was given the cloud builder's path, and one on the cloud the
 * computer's.
 */
import path from "node:path";
import { BOX_DEV_ROOT } from "@/lib/agent-execution/box-workspace-path";
import { projectChannelLock } from "@/lib/execution-access";
import type { BuilderChannel } from "@/lib/constants/statuses";

type ProjectPlace = {
  name: string;
  slug?: string | null;
  dirPath?: string | null;
  gitUrl?: string | null;
};

/** By machine, then by the project's name and slug in lower case. */
export type ProjectFolders = Record<BuilderChannel, Record<string, string>>;

export function projectFoldersByMachine(projects: readonly ProjectPlace[]): ProjectFolders {
  const out: ProjectFolders = { cloud: {}, local: {} };
  for (const p of projects) {
    const stored = p.dirPath?.trim() || null;
    const lock = projectChannelLock(p);
    const slug = p.slug?.trim() || p.name.trim().toLowerCase();
    const folders: Record<BuilderChannel, string | null> = {
      // The builder clones a repository into its own root under this name, so
      // the folder is known there even when none was stored.
      cloud:
        lock === "cloud" && stored
          ? stored
          : lock === "local" || !slug
            ? null
            : path.join(BOX_DEV_ROOT, slug),
      local: lock === "cloud" ? null : stored,
    };
    for (const machine of ["cloud", "local"] as const) {
      const folder = folders[machine];
      if (!folder) continue;
      for (const key of [p.name, p.slug]) {
        if (key?.trim()) out[machine][key.trim().toLowerCase()] = folder;
      }
    }
  }
  return out;
}

/** A run stores the project's folder, whichever machine it was sent to: kept
 *  only when it is not the other machine's. */
export function runFolderOn(
  machine: string,
  projectKey: string,
  folder: string | null,
  folders: ProjectFolders,
): string | null {
  if (!folder || (machine !== "cloud" && machine !== "local")) return folder;
  const key = projectKey.toLowerCase();
  const other = folders[machine === "cloud" ? "local" : "cloud"][key];
  return folder === other && folder !== folders[machine][key]
    ? (folders[machine][key] ?? null)
    : folder;
}
