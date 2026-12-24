"use client";

import { useEffect, useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { PROVIDERS } from "@/lib/agents/provider-specs";
import type { LaunchOptions } from "@/lib/agents/launch-options";
import { NEVER_AUTOMATIC, presetOf, presetPolicy } from "@/lib/switch-policy";
import { modelLabel } from "@/lib/claude-transcript";
import type { SwitchMode, SwitchPolicy } from "@/lib/switch-policy";

/** Every AI tool a session can run on, by the name a person reads. */
const TOOLS = PROVIDERS.filter((p) => p.session).map((p) => ({ id: p.id, label: p.label }));
const TOOL_IDS = TOOLS.map((t) => t.id);
const MACHINES = ["cloud", "local"] as const;

const EMPTY: SwitchPolicy = { tools: {}, machines: {}, models: {} };

/**
 * Per-model and per-machine switching policy (R89). Grok is always ask:
 * it has no Automatic to choose.
 */
export function SwitchPolicySettings() {
  const [policy, setPolicy] = useState<SwitchPolicy>(EMPTY);
  const [note, setNote] = useState<string | null>(null);
  /** The models each tool reported on this account's machines. */
  const [models, setModels] = useState<Record<string, string[]>>({});

  useEffect(() => {
    void fetch("/api/settings/switch-policy", { cache: "no-store" })
      .then((r) => r.json())
      .then((body: { policy?: SwitchPolicy }) => {
        if (body.policy) setPolicy(body.policy);
      })
      .catch(() => setNote("The switching policy could not be read."));
    void fetch("/api/terminal/launch-options", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: LaunchOptions | null) => {
        const found: Record<string, string[]> = {};
        for (const t of body?.machines.flatMap((m) => m.tools) ?? [])
          found[t.id] = [...new Set([...(found[t.id] ?? []), ...t.models])];
        setModels(found);
      })
      // Without the list the tools can still be set; only the models are missing.
      .catch(() => undefined);
  }, []);

  async function save(next: SwitchPolicy) {
    setPolicy(next);
    const res = await fetch("/api/settings/switch-policy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ policy: next }),
    });
    setNote(res.ok ? "Saved." : "The switching policy could not be saved.");
  }

  const keepMine = (next: SwitchPolicy): SwitchPolicy =>
    policy.onlyMine ? { ...next, onlyMine: true } : next;
  const preset = presetOf(policy, TOOL_IDS);
  const modeOf = (kind: "tools" | "machines", id: string): SwitchMode => policy[kind][id] ?? "ask";

  return (
    <section className="space-y-4" aria-labelledby="switch-policy-title">
      <h3 className="ui-micro-label">Where new work may go</h3>
      <Segmented
        label="Where new work may go"
        options={[
          {
            id: "any",
            label: "Anywhere",
            means: "Your computers and Loki Cloud, whichever fits.",
          },
          {
            id: "mine",
            label: "Only my machines",
            means:
              "Work waits for one of your computers. It goes to Loki Cloud only when you pick that yourself.",
          },
        ]}
        value={policy.onlyMine ? "mine" : "any"}
        onChange={(id) => {
          const { onlyMine: _was, ...rest } = policy;
          void save(id === "mine" ? { ...rest, onlyMine: true } : rest);
        }}
      />
      <h3 id="switch-policy-title" className="ui-micro-label">
        When a tool or machine runs out
      </h3>
      <p className="text-sm text-text-secondary">
        The same for every AI tool and machine. Grok always asks first.
      </p>
      <Segmented
        label="When a tool or machine runs out"
        options={[
          {
            id: "ask",
            label: "Ask first",
            means: "Work waits, and Loki asks you before it goes on somewhere else.",
          },
          {
            id: "automatic",
            label: "Automatic",
            means:
              "Work goes on with the next AI tool or machine that is ready. What charges for each use still asks.",
          },
          ...(preset === "own"
            ? [{ id: "own", label: "Your mix", means: "Each AI tool and machine as you set it." }]
            : []),
        ]}
        value={preset}
        onChange={(id) => {
          if (id !== "own") void save(keepMine(presetPolicy(id as "ask" | "automatic", TOOL_IDS)));
        }}
      />
      <details>
        <summary className="ui-tap text-sm text-text-secondary">Set one by one</summary>
        <div className="space-y-4 pt-3">
          {TOOLS.map(({ id: tool, label }) => {
            const never = NEVER_AUTOMATIC.has(tool);
            return (
              <div key={tool} className="flex flex-col gap-1">
                <span className="text-sm text-text-primary">{label}</span>
                {never ? (
                  <p className="text-sm text-text-secondary">Always asks first.</p>
                ) : (
                  <Segmented
                    label={`Switch to ${label}`}
                    options={[
                      { id: "ask", label: "Ask first" },
                      { id: "automatic", label: "Automatic" },
                    ]}
                    value={modeOf("tools", tool)}
                    onChange={(id) =>
                      void save({ ...policy, tools: { ...policy.tools, [tool]: id as SwitchMode } })
                    }
                  />
                )}
                {!never && (models[tool]?.length ?? 0) > 0 && (
                  <details>
                    <summary className="ui-tap text-sm text-text-secondary">By model</summary>
                    <div className="space-y-3 pt-2">
                      {models[tool]!.map((model) => (
                        <div key={model} className="flex flex-col gap-1">
                          <span className="text-sm text-text-secondary">{modelLabel(model)}</span>
                          <Segmented
                            label={`Switch to ${modelLabel(model)}`}
                            options={[
                              { id: "tool", label: `As ${label}` },
                              { id: "ask", label: "Ask first" },
                              { id: "automatic", label: "Automatic" },
                            ]}
                            value={policy.models[model.toLowerCase()] ?? "tool"}
                            onChange={(id) => {
                              const next = { ...policy.models };
                              if (id === "tool") delete next[model.toLowerCase()];
                              else next[model.toLowerCase()] = id as SwitchMode;
                              void save({ ...policy, models: next });
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
          {MACHINES.map((machine) => (
            <div key={machine} className="flex flex-col gap-1">
              <span className="text-sm text-text-primary">
                {machine === "cloud" ? "Loki Cloud" : "Computers"}
              </span>
              <Segmented
                label={`Switch to ${machine === "cloud" ? "Loki Cloud" : "a computer"}`}
                options={[
                  { id: "ask", label: "Ask first" },
                  { id: "automatic", label: "Automatic" },
                ]}
                value={modeOf("machines", machine)}
                onChange={(id) =>
                  void save({
                    ...policy,
                    machines: { ...policy.machines, [machine]: id as SwitchMode },
                  })
                }
              />
            </div>
          ))}
        </div>
      </details>
      {note && <p className="text-sm text-text-secondary">{note}</p>}
    </section>
  );
}
