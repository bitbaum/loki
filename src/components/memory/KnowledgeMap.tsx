"use client";

import Link from "next/link";
import { ArrowUpRight, Compass } from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import {
  KnowledgeMap as MapView,
  type KnowledgeMapControls,
  type KnowledgeMapProps,
} from "@bitbaum/knowledge-map/react";
import type { KnowledgeMap as MapData } from "@bitbaum/knowledge-map";
import { LOKI_VOICE } from "@/components/composer/voice";
import { Segmented } from "@/components/ui/segmented";
import { List, ListRow } from "@/components/ui/list-row";
import { trackUsage } from "@/lib/usage/track";

const controls: KnowledgeMapControls = {
  Link,
  List,
  ListRow,
  Segmented,
  SearchField: ({ value, onChange }) => (
    <DictationField
      value={value}
      onValueChange={onChange}
      ariaLabel="Search your map"
      placeholder="Find a project, idea, connection…"
      multiline={false}
      voice={LOKI_VOICE}
      onKeyDown={(event) => {
        if (event.key === "Escape") onChange("");
      }}
    />
  ),
};

const track: KnowledgeMapProps["onEvent"] = (event) => {
  if (event === "shown") trackUsage({ surface: "memory.map", action: "shown", target: "map" });
  else trackUsage({ surface: "memory.map", action: "tap", target: event });
};

export function KnowledgeMap({ map }: { map: MapData }) {
  return (
    <MapView
      map={map}
      controls={controls}
      onEvent={track}
      exports={{ projectHandoff: true, snapshot: true }}
      emptyState={
        <>
          <Compass aria-hidden />
          <h2>Your map starts with a project</h2>
          <p>Connect your work, then explore what belongs together.</p>
          <Link href="/projects" className="ui-btn-primary">
            Open projects <ArrowUpRight aria-hidden />
          </Link>
        </>
      }
    />
  );
}
