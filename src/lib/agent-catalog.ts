import {
  listAgentRegistry,
  type Agent,
  type AgentOption,
  type AgentRegistryEntry,
} from "@/lib/agent-registry";
import { ALL_ADAPTERS } from "@/lib/agents";

export type SwitchableAgent = Agent;

type AgentCatalogEntry = AgentRegistryEntry & {
  id: AgentOption;
};

export type AgentCatalog = {
  defaultAgent: SwitchableAgent;
  agents: AgentCatalogEntry[];
};

export type AgentAvailabilityOverride = Partial<Record<AgentOption, boolean>>;

export async function readLocalModelInventory() {
  return Promise.all(
    ALL_ADAPTERS.filter((adapter) => adapter.readModelCatalog).map(async (adapter) => {
      const catalog = await adapter.readModelCatalog?.();
      return { id: adapter.id, models: catalog?.models, modelDefault: catalog?.defaultModel };
    }),
  );
}

function isSwitchableAgent(id: AgentOption): id is SwitchableAgent {
  // Driven from the registry's switchable flag where possible; this is a legacy gate
  // that we are relaxing as the registry becomes the full SSOT.
  return id === "claude" || id === "codex" || id === "gemini" || id === "cursor" || id === "grok";
}

export function buildSwitchableAgentCatalog(
  models: Partial<Record<SwitchableAgent, string>>,
  defaultAgent: SwitchableAgent,
  availabilityOverride?: AgentAvailabilityOverride,
  inventory?: ReadonlyArray<{ id: string; models?: string[]; modelDefault?: string | null }> | null,
): AgentCatalog {
  const agents = listAgentRegistry().map((entry) => {
    const reported = inventory?.find((item) => item.id === entry.id);
    if (reported?.models) {
      entry.modelSuggestions = reported.models;
      entry.defaultModel = reported.modelDefault ?? "";
    } else if (inventory && ["codex", "cursor", "grok"].includes(entry.id)) {
      entry.modelSuggestions = [];
      entry.defaultModel = "";
      entry.modelListUnavailable = true;
    }
    const override = availabilityOverride?.[entry.id];
    const availability =
      override === undefined
        ? {}
        : {
            available: override,
            availabilityReason: override
              ? undefined
              : `${entry.label} was not reported as installed by the connected computer.`,
          };
    // Models are user-configured only for the Agent union; openclaw remains
    // launchable in the catalog but has no per-user model preference.
    if (entry.switchable && isSwitchableAgent(entry.id)) {
      const saved = models[entry.id]?.trim();
      const model =
        saved && (!reported?.models || reported.models.includes(saved))
          ? saved
          : entry.defaultModel;
      return {
        ...entry,
        ...availability,
        defaultModel: model,
        modelSuggestions: [...new Set([model, ...entry.modelSuggestions].filter(Boolean))],
      };
    }
    return { ...entry, ...availability };
  });

  return { defaultAgent, agents };
}
