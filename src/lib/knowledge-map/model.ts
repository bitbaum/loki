/** Portable graph contract. No database, React, network or product catalogue. */
export type MapNode = {
  id: string;
  name: string;
  kind: string;
  description: string;
  href?: string;
  links?: { label: string; href: string }[];
  updatedAt: string;
  source: string;
  role?: { label: string; description: string; order: number };
  profile?: { nextStep?: string; doneWhen?: string; problem?: string; solution?: string };
  work?: { date: string; done: string; next: string; tests: string };
};
export type MapEdge = {
  id: string;
  from: string;
  to: string;
  label: string;
  source: string;
  observedAt: string;
  detail?: string;
};
export type KnowledgeMap = {
  programme?: {
    available: boolean;
    links?: { label: string; href: string }[];
    tracks: { title: string; description: string; steps: { title: string; done: boolean }[] }[];
  };
  version: 1;
  visibility: "private";
  generatedAt: string;
  nodes: MapNode[];
  edges: MapEdge[];
  /** Explicit bounds: a partial map must never pretend to be complete. */
  notices: string[];
};

export function connections(map: KnowledgeMap, id: string): MapEdge[] {
  return map.edges.filter((edge) => edge.from === id || edge.to === id);
}

/** Deliberately narrow, reviewable brief; never serializes the database record. */
export function projectHandoff(map: KnowledgeMap, id: string): string {
  const node = map.nodes.find((item) => item.id === id);
  if (!node || node.kind !== "project") throw new Error("Choose a project to export its handoff");
  const byId = new Map(map.nodes.map((item) => [item.id, item]));
  const lines = [
    `# ${node.name} — project handoff`,
    "",
    "Private project context. Review before sharing.",
    `Snapshot: ${map.generatedAt}`,
    `Source: ${node.source}`,
    ...(node.href ? [`Project: ${node.href}`] : []),
    ...(node.links ?? []).map((link) => `${link.label}: ${link.href}`),
    "",
    "## Purpose",
    node.description || "No purpose recorded yet.",
    "",
    "## Next action",
    node.profile?.nextStep ||
      node.work?.next ||
      "Open the project and record its next observable step.",
    ...(node.profile?.doneWhen ? [`Acceptance: ${node.profile.doneWhen}`] : []),
    "",
    "## Last recorded work",
    ...(node.work
      ? [
          `Reported: ${node.work.date}`,
          `Done: ${node.work.done || "Not recorded"}`,
          `Next: ${node.work.next || "Not recorded"}`,
          `Tests (reported, not independently verified): ${node.work.tests || "Not recorded"}`,
        ]
      : [
          "No development log recorded. Open the project and establish current state before changing it.",
        ]),
    "",
    "## Recorded connections",
  ];
  // Only direct project neighbors. No traversal into contacts' other connections.
  for (const edge of connections(map, id)) {
    const neighbor = byId.get(edge.from === id ? edge.to : edge.from);
    if (!neighbor || !["project", "package", "goal"].includes(neighbor.kind)) continue;
    lines.push(
      `- ${edge.from === id ? node.name : neighbor.name} → ${edge.label} → ${edge.to === id ? node.name : neighbor.name}${edge.detail ? ` (${edge.detail})` : ""}. Source: ${edge.source}; observed ${edge.observedAt}.`,
    );
  }
  lines.push(
    "",
    ...(map.programme?.links?.length
      ? [
          "## Programme and research",
          ...map.programme.links.map((link) => `- ${link.label}: ${link.href}`),
          "",
        ]
      : []),
    "## Continue safely",
    "Read the repository's AGENTS.md and current handoff. Inspect the working tree and verify the current state. A recorded connection grants no permission to read or change another project.",
  );
  if (map.notices.length)
    lines.push("", "## Coverage", ...map.notices.map((notice) => `- ${notice}`));
  return lines.join("\n") + "\n";
}
