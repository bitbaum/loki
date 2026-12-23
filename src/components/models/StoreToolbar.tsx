"use client";

import { Search, X } from "lucide-react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import type { StoreLab } from "@/lib/models/store-catalog";
import {
  DEFAULT_FILTERS,
  PRICE_CEILINGS,
  STORE_SORTS,
  serializeFilters,
  type StoreFilters,
  type StoreSort,
} from "@/lib/models/store-filters";

/**
 * The controls over the table: a search box, five yes/no chips, a lab, a
 * price ceiling and a sort. Each control is one filter field, and the whole
 * state is the URL (lib/models/store-filters.ts), so "open-weight models
 * under $1 from Qwen, smartest first" is a link.
 */
const CHIPS: ReadonlyArray<{
  key: "open" | "free" | "vision" | "reasoning" | "mine";
  label: string;
  title: string;
}> = [
  { key: "open", label: "Open weights", title: "Weights published — can run on your own machine" },
  { key: "free", label: "Free to try", title: "Free, or has a free variant on OpenRouter" },
  { key: "vision", label: "Sees images", title: "Takes an image as input" },
  { key: "reasoning", label: "Reasoning", title: "Thinks before answering" },
  { key: "mine", label: "On your keys", title: "Reachable on a key you hold" },
];

export function StoreToolbar({
  filters,
  labs,
  hasKeys,
  onChange,
}: {
  filters: StoreFilters;
  labs: StoreLab[];
  hasKeys: boolean;
  onChange: (next: StoreFilters) => void;
}) {
  const set = <K extends keyof StoreFilters>(key: K, value: StoreFilters[K]) =>
    onChange({ ...filters, [key]: value });
  const active = serializeFilters({ ...filters, sort: DEFAULT_FILTERS.sort }).length > 0;

  return (
    <div className="ui-store-toolbar">
      <label className="relative block min-w-0 flex-1 basis-56">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          className="ui-input w-full pl-9"
          placeholder="Search a model or a lab"
          value={filters.q}
          onChange={(e) => set("q", e.target.value)}
          aria-label="Search models"
        />
      </label>
      <div className="ui-filter-chip-row ui-scroll-fade-right" role="group" aria-label="Filters">
        {CHIPS.filter((c) => c.key !== "mine" || hasKeys).map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={filters[c.key]}
            title={c.title}
            className={filters[c.key] ? "ui-chip-toggle-active" : "ui-chip-toggle"}
            onClick={() => set(c.key, !filters[c.key])}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <ChoiceMenu
          label="Lab"
          align="start"
          bare
          value={filters.lab ?? ""}
          options={[
            { value: "", label: "All labs" },
            ...labs.map((lab) => ({ value: lab.id, label: `${lab.label} · ${lab.count}` })),
          ]}
          onChange={(id) => set("lab", id || null)}
        />
        <ChoiceMenu
          label="Price"
          align="start"
          bare
          value={String(filters.max ?? "")}
          options={[
            { value: "", label: "Any price" },
            ...PRICE_CEILINGS.map((p) => ({ value: String(p.value), label: p.label })),
          ]}
          onChange={(v) => set("max", v ? Number(v) : null)}
        />
        <ChoiceMenu
          label="Sort"
          align="start"
          value={filters.sort}
          options={STORE_SORTS.map((s) => ({ value: s.id, label: s.label }))}
          onChange={(id) => set("sort", id as StoreSort)}
        />
        {active && (
          <button
            type="button"
            className="ui-btn-ghost text-xs"
            onClick={() => onChange({ ...DEFAULT_FILTERS, sort: filters.sort })}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear
          </button>
        )}
      </div>
    </div>
  );
}
