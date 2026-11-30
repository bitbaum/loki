import { KIT_FEATURES } from "@/config/kit-plan";
import { connections, type KnowledgeMap, type MapNode } from "./model";

export function nextMove(
  map: KnowledgeMap,
  node: MapNode,
): { text: string; source: string } | null {
  if (node.profile?.nextStep) return { text: node.profile.nextStep, source: "Project profile" };
  if (node.work?.next) return { text: node.work.next, source: "Latest development report" };
  const goalIds = new Set(connections(map, node.id).map((edge) => edge.to));
  const goal = map.nodes.find((item) => item.kind === "goal" && goalIds.has(item.id));
  return goal ? { text: goal.name, source: "Active goal" } : null;
}

export function projectConnections(map: KnowledgeMap, id: string) {
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const direct = connections(map, id).flatMap((edge) => {
    const node = byId.get(edge.from === id ? edge.to : edge.from);
    return node?.kind === "project" ? [{ node, edge }] : [];
  });
  const packageIds = new Set(
    map.edges
      .filter((edge) => edge.from === id && byId.get(edge.to)?.kind === "package")
      .map((edge) => edge.to),
  );
  const shared = new Map<string, { node: MapNode; capabilities: string[]; packages: string[] }>();
  for (const edge of map.edges) {
    if (edge.from === id || !packageIds.has(edge.to)) continue;
    const node = byId.get(edge.from),
      pkg = byId.get(edge.to);
    if (node?.kind !== "project" || !pkg) continue;
    const row = shared.get(node.id) ?? { node, capabilities: [], packages: [] };
    row.packages.push(pkg.name);
    const capability = KIT_FEATURES[pkg.name]?.plain;
    if (capability && !row.capabilities.includes(capability)) row.capabilities.push(capability);
    shared.set(node.id, row);
  }
  return {
    direct,
    shared: [...shared.values()].sort(
      (a, b) => b.packages.length - a.packages.length || a.node.name.localeCompare(b.node.name),
    ),
    packages: [...packageIds].map((key) => byId.get(key)!).filter(Boolean),
  };
}
