import * as React from "react";
import { createRoot } from "react-dom/client";
import { KnowledgeMap } from "@/components/memory/KnowledgeMap";
import { MAP_FIXTURE, BUSY_MAP } from "./knowledge-map.fixture";
window.fetch = async () =>
  new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
const params = new URLSearchParams(window.location.search);
const empty = params.has("empty");
const fixture = params.has("busy") ? BUSY_MAP : MAP_FIXTURE;
createRoot(document.getElementById("root")!).render(
  <main className="app-page max-w-7xl">
    <KnowledgeMap map={empty ? { ...MAP_FIXTURE, nodes: [], edges: [] } : fixture} />
  </main>,
);
