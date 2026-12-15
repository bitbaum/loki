"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { WalkthroughResponse } from "@/app/api/v1/projects/[id]/walkthrough/route";
import { WALK_COPY as C } from "@/config/walkthrough";
import type { WalkPath } from "@/lib/walkthrough/model";
import { MockScreen } from "./MockScreen";

/**
 * Inside a PRD item: the screen of the walkthrough path that delivers it, so
 * the requirement and its picture are one thing (PRD compute-continuity R942).
 * Shows nothing when the project has no walkthrough or no path names the item.
 * One read per project and PRD while the page is open.
 */
const reads = new Map<string, Promise<WalkPath[]>>();

function pathsOf(projectId: string, slug: string): Promise<WalkPath[]> {
  const key = `${projectId}#${slug}`;
  let p = reads.get(key);
  if (!p) {
    const url = `/api/v1/projects/${projectId}/walkthrough`;
    p = fetch(`${url}?slug=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? (r.json() as Promise<WalkthroughResponse>) : null))
      .then((b) => (b?.walkthrough.state === "ok" ? b.walkthrough.walkthrough.paths : []))
      .catch(() => []);
    reads.set(key, p);
  }
  return p;
}

export function ItemScreen({
  projectId,
  slug,
  item,
}: {
  projectId: string;
  slug: string;
  item: string;
}) {
  const [paths, setPaths] = useState<WalkPath[]>([]);
  useEffect(() => {
    let live = true;
    void pathsOf(projectId, slug).then((all) => {
      if (live) setPaths(all.filter((p) => p.item === item));
    });
    return () => {
      live = false;
    };
  }, [projectId, slug, item]);

  if (paths.length === 0) return null;
  return (
    <section data-item-screen={item}>
      <h3 className="ui-prd-sheet-heading">{C.inItem.heading}</h3>
      {paths.map((p) => (
        <div key={p.id} className="flex flex-col gap-2">
          <p className="ui-prd-sheet-text">{p.want}</p>
          <MockScreen screen={p.phone} label={`${p.title}: ${C.phone}`} />
          <Link
            href={`/projects/${projectId}/walkthrough#${p.id}`}
            className="text-text-secondary self-start text-xs underline"
          >
            {C.inItem.open}
          </Link>
        </div>
      ))}
    </section>
  );
}
