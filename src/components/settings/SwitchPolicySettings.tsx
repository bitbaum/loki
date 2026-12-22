"use client";

import { useEffect, useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import type { SwitchMode, SwitchPolicy } from "@/lib/switch-policy";

const TOOLS = ["claude", "codex", "gemini", "cursor", "grok"] as const;
const MACHINES = ["cloud", "local"] as const;

const EMPTY: SwitchPolicy = { tools: {}, machines: {}, models: {} };

/**
 * Per-model and per-machine switching policy (R89). Grok is always ask:
 * the control is shown, and Automatic is refused.
 */
export function SwitchPolicySettings() {
  const [policy, setPolicy] = useState<SwitchPolicy>(EMPTY);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/settings/switch-policy", { cache: "no-store" })
      .then((r) => r.json())
      .then((body: { policy?: SwitchPolicy }) => {
        if (body.policy) setPolicy(body.policy);
      })
      .catch(() => setNote("The switching policy could not be read."));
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

  const modeOf = (kind: "tools" | "machines", id: string): SwitchMode => policy[kind][id] ?? "ask";

  return (
    <section className="space-y-4" aria-labelledby="switch-policy-title">
      <h3 id="switch-policy-title" className="ui-micro-label">
        When a tool or machine runs out
      </h3>
      <p className="text-sm text-text-secondary">
        Automatic switches happen without asking. Ask waits for your yes. Grok is never switched to
        automatically.
      </p>
      {TOOLS.map((tool) => (
        <div key={tool} className="flex flex-col gap-1">
          <span className="text-sm text-text-primary">{tool}</span>
          <Segmented
            label={`${tool} switch`}
            options={[
              { id: "ask", label: "Ask first" },
              { id: "automatic", label: tool === "grok" ? "Never automatic" : "Automatic" },
            ]}
            value={tool === "grok" ? "ask" : modeOf("tools", tool)}
            onChange={(id) => {
              if (tool === "grok") return;
              void save({
                ...policy,
                tools: { ...policy.tools, [tool]: id as SwitchMode },
              });
            }}
          />
        </div>
      ))}
      {MACHINES.map((machine) => (
        <div key={machine} className="flex flex-col gap-1">
          <span className="text-sm text-text-primary">
            {machine === "cloud" ? "Loki Cloud" : "This computer"}
          </span>
          <Segmented
            label={`${machine} switch`}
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
      {note && <p className="text-sm text-text-secondary">{note}</p>}
    </section>
  );
}
