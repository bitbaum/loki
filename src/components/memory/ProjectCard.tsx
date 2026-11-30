import { ArrowUpRight } from "lucide-react";
import type { KnowledgeMap as MapData, MapNode } from "@/lib/knowledge-map/model";
import { nextMove } from "@/lib/knowledge-map/projects";
export function ProjectCard({
  node,
  map,
  onSelect,
}: {
  node: MapNode;
  map: MapData;
  onSelect: (id: string) => void;
}) {
  const next = nextMove(map, node);
  return (
    <button
      type="button"
      className="ui-memory-project"
      key={node.id}
      onClick={() => onSelect(node.id)}
      aria-label={`Explore ${node.name}`}
    >
      <span className="ui-memory-project-head">
        <strong>{node.name}</strong>
        <ArrowUpRight aria-hidden />
      </span>
      <span className="ui-memory-purpose">
        {node.description ||
          node.role?.description ||
          "Purpose not recorded. Open the project to add it."}
      </span>
      <span className="ui-memory-project-next">
        <span>{next ? "Next" : "Needs context"}</span>
        {next?.text || "Record the next step"}
      </span>
    </button>
  );
}
