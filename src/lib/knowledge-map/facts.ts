import { makeFact } from "@bitbaum/ai-kit/grounding";
import { nextMove } from "./projects";
import type { KnowledgeMap } from "./model";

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
  for (const node of [...safe.values()]
    .filter((node) => node.kind === "project" && named.has(node.id))
    .slice(0, 3)) {
    const move = nextMove(map, node);
    facts.push(
      makeFact({
        kind: "document",
        subject: `${node.name} project context`,
        source: node.source,
        values: {
          title: `${node.name}: purpose and next action`,
          source: `Private project record; ${node.source}; updated ${node.updatedAt}`,
          excerpt: [
            node.description,
            node.role
              ? `Declared ecosystem role: ${node.role.label}. ${node.role.description}`
              : "",
            move
              ? `Next recorded action (${move.source}): ${move.text}`
              : "No next action recorded.",
            node.profile?.doneWhen ? `Done when: ${node.profile.doneWhen}` : "",
            node.href ? `Continue: ${node.href}` : "",
            "Reported context, not independent verification. A link grants no permission.",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      }),
    );
  }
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
  if (map.programme?.available)
    facts.unshift(
      makeFact({
        kind: "document",
        subject: "Connected workspace programme",
        source: "ROADMAP.md",
        values: {
          title: "Why this workspace exists and what happens next",
          source: "Canonical product roadmap",
          excerpt: [
            ...(map.programme.links ?? []).map((link) => `${link.label}: ${link.href}`),
            ...map.programme.tracks.map(
              (track) =>
                `${track.title}: ${track.steps
                  .filter((step) => !step.done)
                  .slice(0, 2)
                  .map((step) => step.title)
                  .join("; ")}`,
            ),
          ].join("\n"),
        },
      }),
    );
  return facts;
}
