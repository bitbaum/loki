import { makeFact } from "@bitbaum/ai-kit/grounding";
import type { KnowledgeMap } from "@bitbaum/knowledge-map";

/** Project context only: never walks into a contact's private neighborhood. */
export function mapConnectionFacts(map: KnowledgeMap, message: string, limit = 12) {
  const safe = new Map(
    map.nodes
      .filter((node) => ["project", "package", "goal"].includes(node.kind))
      .map((node) => [node.id, node]),
  );
  const named = new Set(
    [...safe.values()]
      .filter((node) => message.toLowerCase().includes(node.name.toLowerCase()))
      .map((node) => node.id),
  );
  const edges = map.edges.filter((edge) => safe.has(edge.from) && safe.has(edge.to));
  const relevant = named.size
    ? edges.filter((edge) => named.has(edge.from) || named.has(edge.to))
    : edges;
  const facts = relevant.slice(0, limit).map((edge) => {
    const from = safe.get(edge.from)!,
      to = safe.get(edge.to)!;
    return makeFact({
      kind: "document",
      subject: `${from.name} → ${to.name}`,
      source: edge.source,
      values: {
        title: `${from.name} → ${edge.label} → ${to.name}`,
        source: `Private Memory map; ${edge.source}; observed ${edge.observedAt}`,
        excerpt: `${from.name} → ${edge.label} → ${to.name}.${edge.detail ? ` ${edge.detail}.` : ""} This is a recorded link, not a permission grant. ${map.notices.join(" ")}`,
      },
    });
  });
  facts.unshift(
    makeFact({
      kind: "document",
      subject: "Memory map coverage",
      source: "Private Memory map",
      values: {
        title: "Recorded connection coverage",
        source: "Owned project, goal and package records",
        excerpt: `Showing ${Math.min(relevant.length, limit)} of ${relevant.length} matching recorded links in this snapshot. No recorded link is not proof that no relationship exists. ${map.notices.join(" ")}`,
      },
    }),
  );
  return facts;
}
