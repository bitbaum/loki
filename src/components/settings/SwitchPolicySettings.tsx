"use client";

import { useEffect, useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { sessionToolLabel, sessionToolSpecs } from "@/lib/agents/provider-specs";
import { sessionEngineOrder } from "@/lib/agents/launch-registry";
import type { LaunchOptions } from "@/lib/agents/launch-options";
import {
  EMPTY_SWITCH_POLICY,
  NEVER_AUTOMATIC,
  defaultToolMode,
  policyIsSaved,
  presetOf,
  presetPolicy,
} from "@/lib/switch-policy";
import { AGENT_LABELS } from "@/lib/agent-labels";
import { modelLabel } from "@/lib/claude-transcript";
import type { SwitchMode, SwitchPolicy } from "@/lib/switch-policy";

/** Every AI tool a session can run on, by the name a person reads. */
const TOOLS = sessionToolSpecs().map((p) => ({ id: p.id, label: sessionToolLabel(p) }));
const TOOL_IDS = TOOLS.map((t) => t.id);
const MACHINES = ["cloud", "local"] as const;

/** The tools the one choice speaks for: the ones in the order above it. */
const ORDER_IDS = sessionEngineOrder();

/**
 * Per-model and per-machine switching policy (R89). Grok is always ask:
 * it has no Automatic to choose. What nobody chose is the default, and says so.
 */
export function SwitchPolicySettings() {
  const [policy, setPolicy] = useState<SwitchPolicy>(EMPTY_SWITCH_POLICY);
  /** Until it was read, neither "saved" nor "default" is known. */
  const [read, setRead] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** The models each tool reported on this account's machines. */
  const [models, setModels] = useState<Record<string, string[]>>({});

  useEffect(() => {
    void fetch("/api/settings/switch-policy", { cache: "no-store" })
      .then((r) => r.json())
      .then((body: { policy?: SwitchPolicy }) => {
        if (!body.policy) throw new Error();
        setPolicy(body.policy);
        setRead(true);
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

  const preset = presetOf(policy, ORDER_IDS);
  const modeOf = (kind: "tools" | "machines", id: string): SwitchMode =>
    policy[kind][id] ?? (kind === "tools" ? defaultToolMode(id) : "ask");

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
        When an AI tool runs out
      </h3>
      <p className="text-sm text-text-secondary">
        {!read
          ? "Reading your choice…"
          : policyIsSaved(policy, TOOL_IDS)
            ? "Your saved choice."
            : "Loki's default. You have not changed it."}
      </p>
      <Segmented
        label="When an AI tool runs out"
        options={[
          {
            id: "ask",
            label: "Ask first",
            means: "Work waits, and Loki asks you before another AI tool goes on.",
          },
          {
            id: "automatic",
            label: "Automatic",
            means: `The next AI tool that is ready goes on. ${AGENT_LABELS.grok}, and anything that charges for each use, asks first.`,
          },
          ...(preset === "own"
            ? [{ id: "own", label: "Your mix", means: "Each AI tool as you set it." }]
            : []),
        ]}
        value={read ? preset : null}
        onChange={(id) => {
          if (id === "own" || !read) return;
          const { tools } = presetPolicy(id as "ask" | "automatic", TOOL_IDS);
          void save({ ...policy, tools, models: {} });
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
                {machine === "cloud" ? "Moving work to Loki Cloud" : "Moving work to a computer"}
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
