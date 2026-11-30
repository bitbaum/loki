"use client";

import { WorkspaceReading, WorkspacePlan } from "./WorkspaceProgramme";
import { ProjectCard } from "./ProjectCard";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Copy, Download, Layers, Network } from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { Segmented } from "@/components/ui/segmented";
import { Drawer } from "@/components/ui/modal";
import { List, ListRow } from "@/components/ui/list-row";
import { rankByQuery, type SearchSpec } from "@/lib/search";
import {
  connections,
  projectHandoff,
  type KnowledgeMap as MapData,
  type MapNode,
} from "@/lib/knowledge-map/model";
import { nextMove, projectConnections } from "@/lib/knowledge-map/projects";
import { trackUsage } from "@/lib/usage/track";

const SEARCH: SearchSpec<MapNode> = {
  fields: [
    { name: "name", get: (node) => node.name },
    { name: "purpose", get: (node) => node.description },
  ],
};
const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "projects", label: "All projects" },
  { id: "technical", label: "Technical" },
];
function saveFile(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Project-first workspace: context and action precede the infrastructure view. */
export function KnowledgeMap({ map }: { map: MapData }) {
  const detail = useRef<HTMLDivElement>(null);
  const [view, setView] = useState("overview");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [limit, setLimit] = useState(12);
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false);
  const byId = useMemo(() => new Map(map.nodes.map((node) => [node.id, node])), [map.nodes]);
  const projects = useMemo(
    () =>
      map.nodes
        .filter((node) => node.kind === "project")
        .sort(
          (a, b) => (a.role?.order ?? 99) - (b.role?.order ?? 99) || a.name.localeCompare(b.name),
        ),
    [map.nodes],
  );
  const core = projects
    .filter((node) => node.role)
    .filter(
      (node, i, rows) => rows.findIndex((item) => item.role?.order === node.role?.order) === i,
    );
  const matches = useMemo(
    () =>
      rankByQuery(
        view === "technical" ? map.nodes.filter((node) => node.kind === "package") : projects,
        SEARCH,
        query,
      ),
    [map.nodes, projects, query, view],
  );
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const related = useMemo(
    () => (selected ? projectConnections(map, selected.id) : null),
    [map, selected],
  );
  const move = selected ? nextMove(map, selected) : null;
  const goals = selected
    ? connections(map, selected.id).flatMap((edge) => {
        const node = byId.get(edge.to);
        return node?.kind === "goal" ? [node] : [];
      })
    : [];
  useEffect(() => {
    trackUsage({ surface: "memory.map", action: "shown", target: "overview" });
  }, []);
  useEffect(() => {
    detail.current?.focus({ preventScroll: true });
    if (detail.current) detail.current.scrollTop = 0;
  }, [selectedId]);
  function choose(id: string) {
    if (selectedId && selectedId !== id)
      setTrail((previous) => [...previous.slice(-19), selectedId]);
    setSelectedId(id);
    setMessage("");
    trackUsage({ surface: "memory.map", action: "tap", target: "project" });
  }
  function close() {
    setSelectedId(null);
    setTrail([]);
    setMessage("");
  }
  async function handoff() {
    if (!selected) return;
    const text = projectHandoff(map, selected.id);
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Brief copied. Review its private context before sharing.");
    } catch {
      saveFile(text, "project-handoff.md", "text/markdown");
      setMessage("Brief downloaded. Review before sharing.");
    }
    trackUsage({ surface: "memory.map", action: "tap", target: "handoff" });
  }
  return (
    <section
      className="ui-memory-workspace"
      data-testid="knowledge-map"
      aria-label="Connected workspace"
    >
      <div className="ui-memory-intro">
        <div>
          <p className="ui-memory-kicker">Your connected workspace</p>
          <h2>Your ecosystem, explained.</h2>
          <p>Projects, their purpose and the context to keep moving.</p>
        </div>
        <span className="ui-memory-private">Private</span>
      </div>
      <WorkspaceReading />
      <div className="ui-memory-tools">
        <Segmented
          label="Workspace view"
          options={VIEWS}
          value={view}
          onChange={(value) => {
            setView(value);
            setQuery("");
            setLimit(12);
          }}
        />
        <DictationField
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setLimit(12);
          }}
          ariaLabel="Find a project"
          placeholder={
            view === "technical" ? "Find a building block…" : "Find a project by name or purpose…"
          }
          multiline={false}
          voice={LOKI_VOICE}
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("");
          }}
        />
      </div>
      {view === "overview" && !query && core.length > 0 && (
        <section className="ui-memory-ecosystem" aria-label="How the ecosystem fits together">
          <div className="ui-memory-section-head">
            <div>
              <h3>How the ecosystem fits together</h3>
              <p>Different roles. Select a product to see its work and connections.</p>
            </div>
            <Link
              href="/thoughts/a-connected-workspace-that-earns-its-place"
              className="ui-btn-ghost"
            >
              Read the reasoning <ArrowUpRight aria-hidden />
            </Link>
          </div>
          <div className="ui-memory-pillars">
            {core.map((node) => (
              <button
                type="button"
                key={node.id}
                className="ui-memory-pillar"
                onClick={() => choose(node.id)}
                aria-label={`Explore ${node.name}`}
              >
                <span className="ui-memory-role">{node.role!.label}</span>
                <strong>{node.name}</strong>
                <p>{node.description || node.role!.description}</p>
                <span className="ui-memory-pillar-action">
                  See purpose, connections & next work <ArrowRight aria-hidden />
                </span>
              </button>
            ))}
          </div>
          <p className="ui-memory-source-note">
            Roles describe the ecosystem design. Recorded integrations and shared infrastructure are
            shown separately inside each project.
          </p>
        </section>
      )}
      {(view !== "overview" || query || matches.length > core.length || core.length === 0) && (
        <section
          aria-label={view === "technical" ? "Shared infrastructure" : "Projects in your workspace"}
        >
          <div className="ui-memory-section-head">
            <div>
              <h3>
                {view === "technical"
                  ? "Shared infrastructure"
                  : query
                    ? "Matching projects"
                    : "Projects in your workspace"}
              </h3>
              <p>
                {view === "technical"
                  ? "Inspect technical reuse and the projects affected by a component. Shared code does not establish a business relationship."
                  : "Choose a project to understand it, continue its work or prepare a brief for another agent."}
              </p>
            </div>
            <span className="ui-memory-count">
              {matches.length} {view === "technical" ? "components" : "projects"}
            </span>
          </div>
          {view === "technical" ? (
            <List aria-label="Technical components">
              {matches.slice(0, limit).map((node) => (
                <ListRow
                  key={node.id}
                  title={node.name}
                  secondary="See which projects use this component"
                  icon={Layers}
                  onClick={() => choose(node.id)}
                  chevron
                />
              ))}
            </List>
          ) : (
            <div className="ui-memory-projects">
              {matches
                .filter(
                  (node) =>
                    view !== "overview" || query || !core.some((item) => item.id === node.id),
                )
                .slice(0, view === "overview" && !query ? 6 : limit)
                .map((node) => (
                  <ProjectCard key={node.id} node={node} map={map} onSelect={choose} />
                ))}
            </div>
          )}
          {matches.length === 0 && (
            <div className="ui-memory-empty">
              <p>
                {query
                  ? "No project matches that search."
                  : "Start with a project and give it a clear purpose."}
              </p>
              {query ? (
                <button type="button" className="ui-btn-secondary" onClick={() => setQuery("")}>
                  Clear search
                </button>
              ) : (
                <Link href="/projects" className="ui-btn-primary">
                  Open projects <ArrowUpRight aria-hidden />
                </Link>
              )}
            </div>
          )}
          {view === "overview" && !query && matches.length > core.length + 6 ? (
            <button type="button" className="ui-btn-secondary" onClick={() => setView("projects")}>
              See all {projects.length} projects <ArrowRight aria-hidden />
            </button>
          ) : (
            matches.length > limit && (
              <button
                type="button"
                className="ui-btn-secondary"
                onClick={() => setLimit((value) => value + 12)}
              >
                Show 12 more
              </button>
            )
          )}
        </section>
      )}
      <WorkspacePlan programme={map.programme} />
      <footer className="ui-memory-footer">
        <details>
          <summary>Sources and coverage</summary>
          <p>
            Project profiles, active goals, remembered relationships and observed package uses.
            Snapshot {map.generatedAt.slice(0, 10)}.
          </p>
          {map.notices.map((notice) => (
            <p key={notice}>{notice}</p>
          ))}
        </details>
        <button
          type="button"
          className="ui-btn-ghost"
          onClick={() => setExporting((value) => !value)}
        >
          <Download aria-hidden />
          Export for agents
        </button>
      </footer>
      {exporting && (
        <div className="ui-memory-export">
          <p>
            The full JSON contains private remembered people and ideas. For one project, use its
            focused agent brief. Share only with an agent you trust.
          </p>
          <button
            type="button"
            className="ui-btn-secondary"
            onClick={() =>
              saveFile(
                JSON.stringify(map, null, 2),
                "private-knowledge-map.json",
                "application/json",
              )
            }
          >
            Download private JSON
          </button>
          <button type="button" className="ui-btn-ghost" onClick={() => setExporting(false)}>
            Cancel
          </button>
        </div>
      )}
      {selected && (
        <Drawer title={selected.name} onClose={close} size="xl">
          <div
            className="ui-memory-detail"
            ref={detail}
            tabIndex={-1}
            role="group"
            aria-label={`${selected.name} context`}
          >
            <div className="ui-memory-breadcrumb">
              <button type="button" className="ui-btn-ghost" onClick={close}>
                <Network aria-hidden />
                Ecosystem overview
              </button>
              {trail.length > 0 && (
                <button
                  type="button"
                  className="ui-btn-ghost"
                  onClick={() => {
                    const previous = trail.at(-1);
                    setTrail((items) => items.slice(0, -1));
                    if (previous) {
                      setSelectedId(previous);
                      setMessage("");
                    }
                  }}
                >
                  <ArrowLeft aria-hidden />
                  Back to {byId.get(trail.at(-1)!)?.name}
                </button>
              )}
            </div>
            {selected.role && (
              <div className="ui-memory-role-note">
                <strong>{selected.role.label}</strong>
                <p>{selected.role.description}</p>
                <span>Declared ecosystem role</span>
              </div>
            )}
            <section>
              <h3>What it does</h3>
              <p>
                {selected.description ||
                  "Purpose not recorded yet. Open the project and add a short explanation of who it helps and what it does."}
              </p>
            </section>
            {selected.kind === "project" && (
              <>
                <section className="ui-memory-next-move">
                  <p className="ui-memory-kicker">Next move</p>
                  <h3>{move?.text || "Record the next observable step."}</h3>
                  <p>
                    {move?.source ||
                      "The project needs a next step before an agent can continue reliably."}
                  </p>
                  {selected.profile?.doneWhen && (
                    <p>
                      <strong>Done when:</strong> {selected.profile.doneWhen}
                    </p>
                  )}
                </section>
                <div className="ui-memory-actions">
                  {selected.href && (
                    <Link href={selected.href} className="ui-btn-primary">
                      Open project workspace <ArrowUpRight aria-hidden />
                    </Link>
                  )}
                  <button type="button" className="ui-btn-secondary" onClick={handoff}>
                    <Copy aria-hidden />
                    Copy agent brief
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
                    Download brief
                  </button>
                </div>
                <p role="status" className="ui-memory-status">
                  {message}
                </p>
                {related && related.direct.length > 0 && (
                  <section>
                    <h3>Recorded project relationships</h3>
                    <List>
                      {related.direct.map(({ node, edge }) => (
                        <ListRow
                          key={edge.id}
                          title={node.name}
                          secondary={`${edge.from === selected.id ? selected.name : node.name} ${edge.label} ${edge.to === selected.id ? selected.name : node.name} · ${edge.source} · ${edge.observedAt.slice(0, 10)}`}
                          onClick={() => choose(node.id)}
                          chevron
                        />
                      ))}
                    </List>
                  </section>
                )}
                {goals.length > 0 && (
                  <section>
                    <h3>What this project is working toward</h3>
                    <List>
                      {goals.map((goal) => (
                        <ListRow
                          key={goal.id}
                          title={goal.name}
                          secondary={goal.description}
                          href={goal.href}
                          chevron
                        />
                      ))}
                    </List>
                  </section>
                )}
                {related && related.shared.length > 0 && (
                  <section>
                    <h3>Where work can be reused</h3>
                    <p>
                      These projects share building blocks. This is evidence of technical reuse, not
                      proof of integration or ownership.
                    </p>
                    <List>
                      {related.shared.slice(0, 12).map(({ node, capabilities, packages }) => (
                        <ListRow
                          key={node.id}
                          title={node.name}
                          secondary={
                            capabilities.length
                              ? `Shared ${capabilities.slice(0, 4).join(", ")}${capabilities.length > 4 ? "…" : ""}`
                              : `${packages.length} shared building ${packages.length === 1 ? "block" : "blocks"}`
                          }
                          onClick={() => choose(node.id)}
                          chevron
                        />
                      ))}
                    </List>
                  </section>
                )}
                <details className="ui-memory-technical">
                  <summary>Technical dependencies & source records</summary>
                  <List>
                    {related?.packages.map((pkg) => (
                      <ListRow
                        key={pkg.id}
                        title={pkg.name}
                        secondary="Observed package use"
                        onClick={() => choose(pkg.id)}
                        chevron
                      />
                    ))}
                  </List>
                  <p>
                    {selected.source} · updated {selected.updatedAt.slice(0, 10)}
                  </p>
                  {selected.work && (
                    <p>
                      Last reported work: {selected.work.done || "Not recorded"}. Tests are
                      reported, not independently verified: {selected.work.tests || "Not recorded"}.
                    </p>
                  )}
                </details>
              </>
            )}
            {selected.kind === "package" && (
              <section>
                <h3>Projects using this component</h3>
                <List>
                  {connections(map, selected.id).map((edge) => {
                    const node = byId.get(edge.from);
                    return node ? (
                      <ListRow
                        key={edge.id}
                        title={node.name}
                        secondary={`${edge.detail || "Version not recorded"} · observed ${edge.observedAt.slice(0, 10)}`}
                        onClick={() => choose(node.id)}
                        chevron
                      />
                    ) : null;
                  })}
                </List>
              </section>
            )}
            {!!selected.links?.length && (
              <div className="ui-memory-links">
                {selected.links.map((link) => (
                  <a
                    href={link.href}
                    key={link.label}
                    className="ui-btn-ghost"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link.label}
                    <ArrowUpRight aria-hidden />
                  </a>
                ))}
              </div>
            )}
            <Link
              href="/thoughts/a-connected-workspace-that-earns-its-place"
              className="ui-btn-ghost"
            >
              Why this is in Loki <ArrowUpRight aria-hidden />
            </Link>
          </div>
        </Drawer>
      )}
    </section>
  );
}
