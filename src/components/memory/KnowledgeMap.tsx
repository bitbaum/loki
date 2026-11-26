"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  Check,
  Compass,
  Copy,
  Download,
  Network,
  Package,
  Sparkles,
  Target,
} from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { Segmented } from "@/components/ui/segmented";
import { List, ListRow } from "@/components/ui/list-row";
import { rankByQuery, type SearchSpec } from "@/lib/search";
import {
  connections,
  constellation,
  neighborhood,
  projectHandoff,
  type KnowledgeMap as MapData,
  type MapNode,
} from "@/lib/knowledge-map/model";
import { trackUsage } from "@/lib/usage/track";

const SEARCH: SearchSpec<MapNode> = {
  fields: [
    { name: "name", get: (node) => node.name },
    { name: "description", get: (node) => node.description },
    { name: "kind", get: (node) => node.kind },
  ],
};
const LENSES = [
  { id: "project", label: "Projects" },
  { id: "package", label: "Building blocks" },
  { id: "all", label: "Everything" },
];
const ICONS = { package: Package, goal: Target, project: Box };
const icon = (kind: string) => ICONS[kind as keyof typeof ICONS] ?? Network;
function NodeIcon({ kind }: { kind: string }) {
  if (kind === "package") return <Package aria-hidden />;
  if (kind === "goal") return <Target aria-hidden />;
  if (kind === "project") return <Box aria-hidden />;
  return <Network aria-hidden />;
}

function saveFile(text: string, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Renderer consumes only the portable contract; it never fetches or infers edges. */
export function KnowledgeMap({ map }: { map: MapData }) {
  const center = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [lens, setLens] = useState("project");
  const [selectedId, setSelectedId] = useState(
    map.nodes.find((node) => node.kind === "project")?.id ?? map.nodes[0]?.id ?? "",
  );
  const [trail, setTrail] = useState<string[]>([]);
  const [limit, setLimit] = useState(30);
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false);
  const byId = useMemo(() => new Map(map.nodes.map((node) => [node.id, node])), [map.nodes]);
  const selected = byId.get(selectedId) ?? map.nodes[0];
  const degree = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of map.edges) {
      counts.set(edge.from, (counts.get(edge.from) ?? 0) + 1);
      counts.set(edge.to, (counts.get(edge.to) ?? 0) + 1);
    }
    return counts;
  }, [map.edges]);
  const matches = useMemo(
    () =>
      rankByQuery(
        map.nodes.filter((node) => lens === "all" || node.kind === lens),
        SEARCH,
        query,
      ),
    [map.nodes, lens, query],
  );
  const nearby = useMemo(
    () => (selected ? neighborhood(map, selected.id, 8) : { nodes: [], total: 0, edges: [] }),
    [map, selected],
  );
  const positions = useMemo(() => constellation(nearby.nodes), [nearby.nodes]);
  useEffect(() => {
    trackUsage({ surface: "memory.map", action: "shown", target: "map" });
  }, []);

  function choose(id: string, remember = true) {
    if (remember && selected && id !== selected.id)
      setTrail((previous) => [...previous.slice(-19), selected.id]);
    setSelectedId(id);
    setMessage("");
    setExporting(false);
    center.current?.focus({ preventScroll: true });
    center.current?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    trackUsage({ surface: "memory.map", action: "tap", target: "select" });
  }
  async function copyHandoff() {
    if (!selected) return;
    const text = projectHandoff(map, selected.id);
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Project handoff copied. Review before sharing with another agent.");
    } catch {
      saveFile(text, "project-handoff.md", "text/markdown");
      setMessage("Clipboard unavailable. Your handoff was downloaded instead.");
    }
    trackUsage({ surface: "memory.map", action: "tap", target: "handoff" });
  }

  if (!selected)
    return (
      <div className="ui-map-empty">
        <Compass aria-hidden />
        <h2>Your map starts with a project</h2>
        <p>Connect your work, then explore what belongs together.</p>
        <Link href="/projects" className="ui-btn-primary">
          Open projects <ArrowUpRight aria-hidden />
        </Link>
      </div>
    );
  const connectedEdges = connections(map, selected.id);
  return (
    <section
      className="ui-knowledge-map"
      aria-label="Your knowledge map"
      data-testid="knowledge-map"
    >
      <header className="ui-map-heading">
        <div>
          <span className="ui-map-eyebrow">
            <Compass aria-hidden /> Your connected world
          </span>
          <h2>See how it all fits.</h2>
          <p>Follow a connection. Find your next move.</p>
        </div>
        <span className="ui-map-privacy">Private · only your records</span>
      </header>
      {map.notices.map((notice) => (
        <p className="ui-map-notice" key={notice}>
          {notice}
        </p>
      ))}
      <div className="ui-map-workspace">
        <aside className="ui-map-directory" aria-label="Find something in your map">
          <Segmented
            label="Explore by kind"
            options={LENSES}
            value={lens}
            onChange={(value) => {
              setLens(value);
              setLimit(30);
            }}
          />
          <DictationField
            value={query}
            onValueChange={(value) => {
              setQuery(value);
              setLimit(30);
            }}
            ariaLabel="Search your map"
            placeholder="Find a project, idea, connection…"
            multiline={false}
            voice={LOKI_VOICE}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
          />
          <div className="ui-map-results" aria-label="Map results">
            {matches.slice(0, limit).map((node) => {
              const Icon = icon(node.kind);
              return (
                <button
                  key={node.id}
                  type="button"
                  className="ui-map-result"
                  aria-pressed={selected.id === node.id}
                  onClick={() => choose(node.id)}
                >
                  <Icon aria-hidden />
                  <span>
                    <strong>{node.name}</strong>
                    <small>
                      {node.kind} · {degree.get(node.id) ?? 0} connections
                    </small>
                  </span>
                  <ArrowUpRight aria-hidden />
                </button>
              );
            })}
            {matches.length === 0 && (
              <div className="ui-map-no-results">
                <p>No matches in this view.</p>
                <button
                  type="button"
                  className="ui-btn-ghost"
                  onClick={() => {
                    setLens("all");
                    setQuery("");
                  }}
                >
                  Show everything
                </button>
              </div>
            )}
            {matches.length > limit && (
              <button
                type="button"
                className="ui-btn-ghost w-full"
                onClick={() => setLimit((value) => value + 30)}
              >
                Show 30 more · {matches.length - limit} remaining
              </button>
            )}
          </div>
        </aside>
        <div className="ui-map-explorer">
          <span className="sr-only" role="status">
            Exploring {selected.name}, {nearby.total} neighbors
          </span>
          <div className="ui-map-canvas-toolbar">
            <button
              type="button"
              className="ui-btn-ghost"
              disabled={!trail.length}
              onClick={() => {
                const previous = trail.at(-1);
                setTrail((value) => value.slice(0, -1));
                if (previous) choose(previous, false);
              }}
            >
              <ArrowLeft aria-hidden />
              Back
            </button>
            <span>One connection away</span>
            <button
              type="button"
              className="ui-btn-ghost"
              disabled={!nearby.nodes.length}
              onClick={() => {
                const next = nearby.nodes[Math.floor(Math.random() * nearby.nodes.length)];
                if (next) choose(next.id);
              }}
            >
              <Sparkles aria-hidden />
              Explore
            </button>
          </div>
          <div className="ui-map-canvas" aria-label={`Connections around ${selected.name}`}>
            <svg
              className="ui-map-lines"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {positions.map(({ node, x, y }) => (
                <path key={node.id} d={`M 50 50 C 50 ${y}, ${x} 50, ${x} ${y}`} />
              ))}
            </svg>
            <div className="ui-map-orbit" aria-hidden />
            <div
              className="ui-map-center"
              ref={center}
              tabIndex={-1}
              role="group"
              aria-label={`Selected ${selected.name}`}
            >
              <span className="ui-map-node-symbol" data-kind={selected.kind}>
                <NodeIcon kind={selected.kind} />
              </span>
              <strong>{selected.name}</strong>
              <small>{selected.kind}</small>
            </div>
            {positions.map(({ node, x, y }) => {
              const Icon = icon(node.kind);
              return (
                <button
                  type="button"
                  key={node.id}
                  className="ui-map-satellite"
                  style={{ left: `${x}%`, top: `${y}%` }}
                  onClick={() => choose(node.id)}
                  aria-label={`Explore ${node.name}, ${node.kind}`}
                >
                  <span className="ui-map-node-symbol" data-kind={node.kind}>
                    <Icon aria-hidden />
                  </span>
                  <strong>{node.name}</strong>
                  <small>{node.kind}</small>
                </button>
              );
            })}
            {!nearby.total && <p className="ui-map-island">No connections recorded yet.</p>}
          </div>
          <div className="ui-map-caption">
            <span>
              {nearby.total > 8
                ? `Showing 8 of ${nearby.total} neighbors · full list below`
                : `${nearby.total} ${nearby.total === 1 ? "neighbor" : "neighbors"}`}
            </span>
            <span>Lines represent recorded links</span>
          </div>
          <div className="ui-map-detail" key={selected.id}>
            <div className="ui-map-detail-heading">
              <div>
                <span className="ui-map-eyebrow">{selected.kind}</span>
                <h3>{selected.name}</h3>
              </div>
              {selected.href && (
                <Link href={selected.href} className="ui-btn-secondary">
                  Open <ArrowUpRight aria-hidden />
                </Link>
              )}
            </div>
            <p className="ui-map-description">
              {selected.description || "No description recorded."}
            </p>
            {!!selected.links?.length && (
              <div className="ui-map-actions">
                {selected.links.map((link) => (
                  <a
                    key={link.label}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="ui-btn-ghost"
                  >
                    {link.label}
                    <ArrowUpRight aria-hidden />
                  </a>
                ))}
              </div>
            )}
            <p className="ui-map-provenance">
              {selected.source} · updated {new Date(selected.updatedAt).toISOString().slice(0, 10)}
            </p>
            {selected.work && (
              <div className="ui-map-next">
                <span className="ui-map-eyebrow">Next recorded move</span>
                <p>{selected.work.next || "No next step recorded."}</p>
                <small>Development log · {selected.work.date} · reported work</small>
              </div>
            )}
            {selected.kind === "project" && (
              <div className="ui-map-actions">
                <button type="button" className="ui-btn-secondary" onClick={copyHandoff}>
                  {message ? <Check aria-hidden /> : <Copy aria-hidden />}Copy agent handoff
                </button>
                <button
                  type="button"
                  className="ui-btn-ghost"
                  onClick={() =>
                    saveFile(
                      projectHandoff(map, selected.id),
                      "project-handoff.md",
                      "text/markdown",
                    )
                  }
                >
                  <Download aria-hidden />
                  Markdown
                </button>
              </div>
            )}
            <p role="status" className="ui-map-status">
              {message}
            </p>
            <h4 className="ui-map-connections-heading">
              {selected.kind === "package" ? "Projects built with this" : "Recorded connections"}
            </h4>
            <List aria-label="Recorded connections">
              {connectedEdges.slice(0, 100).map((edge) => {
                const outgoing = edge.from === selected.id;
                const neighbor = byId.get(outgoing ? edge.to : edge.from);
                if (!neighbor) return null;
                return (
                  <ListRow
                    key={edge.id}
                    onClick={() => choose(neighbor.id)}
                    icon={icon(neighbor.kind)}
                    title={neighbor.name}
                    secondary={`${outgoing ? "→" : "←"} ${edge.label}${edge.detail ? ` · ${edge.detail}` : ""} · ${edge.source} · ${edge.observedAt.slice(0, 10)}`}
                    chevron
                  />
                );
              })}
            </List>
            {connectedEdges.length > 100 && (
              <p className="ui-map-provenance">
                Showing 100 relationships. Export JSON for the full snapshot.
              </p>
            )}
            {!connectedEdges.length && (
              <p className="ui-map-provenance">
                No recorded links. Similar names alone do not establish a connection.
              </p>
            )}
          </div>
        </div>
      </div>
      <footer className="ui-map-footer">
        <p>
          {map.nodes.length} things · {map.edges.length} recorded links · snapshot{" "}
          {map.generatedAt.slice(0, 10)}
        </p>
        <button
          type="button"
          className="ui-btn-ghost"
          onClick={() => setExporting((value) => !value)}
        >
          <Download aria-hidden />
          Agent-readable map
        </button>
      </footer>
      {exporting && (
        <div className="ui-map-export">
          <p>
            This JSON contains your private map, including remembered people and ideas. Share only
            with an agent you trust. Use a project handoff for narrower context.
          </p>
          <button
            type="button"
            className="ui-btn-secondary"
            onClick={() => {
              saveFile(
                JSON.stringify(map, null, 2),
                "private-knowledge-map.json",
                "application/json",
              );
              trackUsage({ surface: "memory.map", action: "tap", target: "export-json" });
            }}
          >
            Download private JSON
          </button>
          <button type="button" className="ui-btn-ghost" onClick={() => setExporting(false)}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
