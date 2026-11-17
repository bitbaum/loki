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
  version: 1;
  /** Describes this already-authorized projection. It does not grant access. */
  visibility: "private" | "workspace" | "public";
  generatedAt: string;
  nodes: MapNode[];
  edges: MapEdge[];
  /** Explicit bounds: a partial map must never pretend to be complete. */
  notices: string[];
};

export function connections(map: KnowledgeMap, id: string): MapEdge[] {
  return map.edges.filter((edge) => edge.from === id || edge.to === id);
}

/** Stable focus + one hop: rendering stays bounded independently of graph size. */
export function neighborhood(map: KnowledgeMap, id: string, limit = 12) {
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const edges = connections(map, id);
  const ids = [...new Set(edges.map((edge) => (edge.from === id ? edge.to : edge.from)))];
  const nodes = ids.map((key) => byId.get(key)).filter((node): node is MapNode => !!node);
  nodes.sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  return { nodes: nodes.slice(0, limit), total: nodes.length, edges };
}

/** Deterministic two-column constellation. Native buttons carry the semantics. */
export function constellation(nodes: readonly MapNode[]) {
  return nodes.map((node, index) => {
    const side = index % 2;
    const count = Math.ceil((nodes.length - side) / 2);
    const row = Math.floor(index / 2);
    return { node, x: side ? 81 : 19, y: 16 + (count === 1 ? 34 : (row * 68) / (count - 1)) };
  });
}

/** Deliberately narrow, reviewable brief; never serializes the database record. */
export function projectHandoff(map: KnowledgeMap, id: string): string {
  const node = map.nodes.find((item) => item.id === id);
  if (!node || node.kind !== "project") throw new Error("Choose a project to export its handoff");
  const byId = new Map(map.nodes.map((item) => [item.id, item]));
  const lines = [
    `# ${node.name} — project handoff`,
    "",
    map.visibility === "private"
      ? "Private project context. Review before sharing."
      : "Project context. Review before sharing.",
    `Snapshot: ${map.generatedAt}`,
    `Source: ${node.source}`,
    ...(node.href ? [`Project: ${node.href}`] : []),
    ...(node.links ?? []).map((link) => `${link.label}: ${link.href}`),
    "",
    "## Purpose",
    node.description || "No purpose recorded yet.",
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
    "## Continue safely",
    "Read the repository's AGENTS.md and current handoff. Inspect the working tree and verify the current state. A recorded connection grants no permission to read or change another project.",
  );
  if (map.notices.length)
    lines.push("", "## Coverage", ...map.notices.map((notice) => `- ${notice}`));
  return lines.join("\n") + "\n";
}
