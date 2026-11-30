import { APP_URL } from "@/config/brand";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRoadmapMarkdown } from "@/lib/register/repo-records";
import type { KnowledgeMap } from "./model";

/** One roadmap, also rendered by /roadmap and published by the fleet map. */
export function workspaceProgramme(): NonNullable<KnowledgeMap["programme"]> {
  try {
    const items = parseRoadmapMarkdown(readFileSync(join(process.cwd(), "ROADMAP.md"), "utf8"));
    return {
      available: true,
      links: [
        {
          label: "Workspace rationale and research",
          href: `${APP_URL}/thoughts/a-connected-workspace-that-earns-its-place`,
        },
        { label: "Verification and evaluation", href: `${APP_URL}/thoughts/proof-before-autonomy` },
        { label: "Canonical roadmap", href: `${APP_URL}/roadmap#now` },
      ],
      tracks: items
        .filter((item) =>
          ["A connected workspace", "Execution that proves its result"].includes(item.title),
        )
        .map((item) => ({
          title: item.title,
          description: item.line ?? "",
          steps: (item.milestones ?? []).map((step) => ({
            title: step.title,
            done: step.done === true,
          })),
        })),
    };
  } catch {
    return { available: false, tracks: [] };
  }
}
