/**
 * PRD files that sit in a project checkout on this server. The repository
 * mirror is tried first; this is the fallback when the file was never
 * committed. A folder that cannot be read is reported with the path and the
 * reason, never as "no PRD".
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { BOX_DEV_ROOT } from "@/lib/agent-execution/box-workspace-path";
import { pickPrdFile } from "./mirror";
import { parsePrd } from "./parse";

export type LocalPrdRead =
  | { ok: true; path: string; done: string[]; left: string[] }
  | { ok: false; looked: string; why: string };

function rootsFor(repoName: string): string[] {
  return [
    join(BOX_DEV_ROOT, repoName, "docs", "prd"),
    join("/home/ubuntu/dev", repoName, "docs", "prd"),
  ];
}

export function readLocalPrd(repoName: string): LocalPrdRead {
  const looked: string[] = [];
  for (const root of rootsFor(repoName)) {
    looked.push(root);
    if (!existsSync(root)) continue;
    try {
      const slugs = readdirSync(root).filter((name) => {
        try {
          return statSync(join(root, name)).isDirectory();
        } catch {
          return false;
        }
      });
      for (const slug of slugs) {
        const dir = join(root, slug);
        const file = pickPrdFile(readdirSync(dir));
        if (!file) continue;
        const path = join(dir, file);
        const parsed = parsePrd(readFileSync(path, "utf8"));
        const ids = parsed.items.map((item) => item.id);
        return { ok: true, path, done: [], left: ids };
      }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      return {
        ok: false,
        looked: root,
        why:
          code === "EACCES"
            ? `Loki looked in ${root} and cannot read it: the files are not readable by the app.`
            : `Loki looked in ${root} and could not read the PRD.`,
      };
    }
  }
  return {
    ok: false,
    looked: looked.join(" and "),
    why: `Loki looks in the repository docs/prd and in ${looked.join(" and ")}. No readable PRD was found there.`,
  };
}
