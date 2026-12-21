import fs from "fs";
import path from "path";
import { APP_SLUG } from "@/config/brand";
import { HOME } from "@/lib/constants";
import { AGENT_IDS, type Agent, sanitizeAgentId, syncAgentSettings } from "@/lib/agent-registry";
import { findAdapter } from "@/lib/agents";

const DEFAULT_AGENT: Agent = "claude";

const AGENT_PREFERENCES_FILE = path.join(HOME, ".config", `${APP_SLUG}-agent.json`);
const LEGACY_AGENT_PREFERENCES_FILE = path.join(HOME, ".config", "cockpit-agent.json");

export type AgentPreferences = {
  defaultAgent: Agent;
  models: Partial<Record<Agent, string>>;
};

type LegacyAgentConfig = {
  agent?: string;
  model?: string;
};

function normalizePreferences(
  raw: Partial<AgentPreferences & LegacyAgentConfig>,
): AgentPreferences {
  const defaultAgent = sanitizeAgentId(raw.defaultAgent ?? raw.agent ?? DEFAULT_AGENT);
  const currentModels = raw.models ?? {};

  const models: Partial<Record<Agent, string>> = {};
  for (const agent of AGENT_IDS) {
    const model = currentModels[agent];
    if (typeof model === "string" && model.trim()) models[agent] = model.trim();
  }

  if (!currentModels[defaultAgent] && raw.model) {
    models[defaultAgent] = raw.model.trim();
  }

  return { defaultAgent, models };
}

export function readAgentPreferences(): AgentPreferences {
  let raw: Partial<AgentPreferences & LegacyAgentConfig>;
  try {
    const file = fs.existsSync(AGENT_PREFERENCES_FILE)
      ? AGENT_PREFERENCES_FILE
      : LEGACY_AGENT_PREFERENCES_FILE;
    raw = JSON.parse(fs.readFileSync(file, "utf-8")) as Partial<
      AgentPreferences & LegacyAgentConfig
    >;
  } catch {
    return normalizePreferences({ defaultAgent: DEFAULT_AGENT });
  }
  return normalizePreferences(raw);
}

export function writeAgentPreferences(preferences: AgentPreferences): AgentPreferences {
  const normalized = normalizePreferences(preferences);
  fs.mkdirSync(path.dirname(AGENT_PREFERENCES_FILE), { recursive: true });
  fs.writeFileSync(AGENT_PREFERENCES_FILE, JSON.stringify(normalized, null, 2));

  if (normalized.models.claude) syncAgentSettings("claude", normalized.models.claude);
  return normalized;
}

export function resolveAgentConfig(preferences = readAgentPreferences()): {
  agent: Agent;
  model: string;
} {
  const agent = preferences.defaultAgent;
  return {
    agent,
    model: preferences.models[agent] ?? findAdapter(agent)?.readConfiguredModel() ?? "",
  };
}
