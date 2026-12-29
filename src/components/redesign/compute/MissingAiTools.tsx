"use client";

import { useEffect, useState } from "react";
import { AGENT_LABELS, type AnyAgentId } from "@/lib/agent-labels";
import {
  getLokiDesktop,
  type InstalledCLIs,
  type LokiDesktopBridge,
} from "@/components/desktop/types";
import { postJson } from "@/lib/api/fetch";

const AI_TOOLS: AnyAgentId[] = ["claude", "codex", "grok", "gemini", "cursor"];

type Scan = Pick<LokiDesktopBridge, "getInstalledCLIs">;
const canScan = (bridge: Partial<LokiDesktopBridge> | undefined): bridge is Scan =>
  typeof bridge?.getInstalledCLIs === "function";

/**
 * The AI tools this computer does not have, each with Install. Only Loki
 * Desktop can look at the computer it runs on, so in a browser there is
 * nothing to say and nothing is drawn.
 *
 * The install runs in a terminal of its own that can be watched; it is asked
 * for here, and said to be asked for, never said to be done.
 */
export function MissingAiTools() {
  const [found, setFound] = useState<InstalledCLIs | null>(null);
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const bridge = getLokiDesktop();
    if (!canScan(bridge)) return;
    let cancelled = false;
    bridge
      .getInstalledCLIs()
      .then((scan) => {
        if (!cancelled) setFound(scan);
      })
      .catch(() => {
        // Not known is not "missing": the row stays away.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const missing = found ? AI_TOOLS.filter((tool) => !found.agents[tool]) : [];
  if (missing.length === 0) return null;

  async function install(tool: AnyAgentId) {
    setFailed(null);
    setAsked((prev) => new Set(prev).add(tool));
    const ok = await postJson("/api/agent/install-cli", { agent: tool })
      .then((response) => response.ok)
      .catch(() => false);
    if (ok) return;
    setAsked((prev) => new Set([...prev].filter((t) => t !== tool)));
    setFailed(`${AGENT_LABELS[tool]} could not be installed. Try again.`);
  }

  return (
    <div className="ui-mrow-line flex-wrap py-2">
      <span className="ui-mrow-line-label">Not installed</span>
      <span className="flex min-w-0 flex-1 flex-wrap gap-2">
        {missing.map((tool) => (
          <button
            key={tool}
            type="button"
            className="ui-btn-secondary min-h-11 px-3 text-sm"
            disabled={asked.has(tool)}
            onClick={() => void install(tool)}
          >
            {asked.has(tool) ? `${AGENT_LABELS[tool]}: asked for` : `Install ${AGENT_LABELS[tool]}`}
          </button>
        ))}
      </span>
      {failed && (
        <span className="ui-error w-full" role="alert">
          {failed}
        </span>
      )}
    </div>
  );
}
