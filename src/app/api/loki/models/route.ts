/**
 * What the composer's model picker is allowed to offer.
 *
 * ── Why this is a list of STARTING POINTS, not a pin ─────────────────────────
 * Loki does not run on a model, it runs on a CHAIN: strongest first, stepping
 * across vendors when one rots or runs dry (see config/chat-models.ts). A picker
 * that hard-pinned a model would reintroduce the single point of failure the
 * chain exists to remove. So a choice here names where the chain STARTS —
 * `chainFrom()` already has exactly that semantic — and the fallback below it
 * stays intact. The UI says so rather than implying a pin.
 *
 * ── The user's own keys come first ───────────────────────────────────────────
 * A person who brought keys (Settings → AI) sees those models at the top,
 * marked as theirs; picking one starts THEIR chain there. The server's own
 * chain follows, for everyone.
 *
 * ── Locked rows are real, never fake-enabled ─────────────────────────────────
 * A vendor whose key is not set on this server is listed and disabled, and the
 * way out is named: add your own key. Hiding it would answer "why can't I use
 * X?" with silence; enabling it would answer with a failed turn; naming a
 * server environment variable would answer a person with a deploy instruction.
 */
import { CUSTOM_VENDOR_ID, vendorById, wireModelId } from "@/config/model-vendors";
import { perAnswer } from "@/lib/models/auto-picks";
import { getApiUserId } from "@/lib/session";
import { jsonOk, jsonError } from "@/lib/api/route-helpers";
import { CHAT_CHAIN, providerModels, usableChatChain } from "@/config/chat-models";
import { listOwnModels } from "@/db/queries/user-model-keys";
import { MODEL_STORE_PATH } from "@/lib/own-model-path";
import { autoSummary, routingFor } from "@/lib/models/routing";
import type { LokiModelOption, LokiModelsResponse } from "@/lib/loki/models";

/** Auto's three tiers, as the job each model does for a person. */
const ROLE_BY_TIER: Record<string, string> = {
  frontier: "Strongest",
  standard: "Everyday",
  economy: "Quickest",
};

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);

  const options: LokiModelOption[] = [];

  const own = await listOwnModels(userId).catch(() => []);
  // Every model each key REACHES, not just the one it was saved with: an
  // Anthropic key offered only Sonnet, so Opus, Haiku and Fable on the same
  // key could not be picked (2026-12-08). The list is Auto's candidates — the
  // catalogue's models that the key's own /models names (lib/models/
  // key-reach.ts) — with the catalogue's name and a rough cost per answer.
  // A router reaches everything, so it shows the strongest few.
  // Computed with no key too: then it is only what each lab's key would unlock.
  const routing = await routingFor(userId).catch(() => null);
  const seen = new Set<string>();
  for (const m of own) {
    const provider =
      m.vendor === CUSTOM_VENDOR_ID && m.label
        ? m.label
        : (vendorById(m.vendor)?.label ?? m.vendor);
    const reach = (routing?.candidates ?? []).filter((c) => c.vendor === m.vendor);
    const stored = wireModelId(m.vendor, m.model);
    const rows = [
      reach.find((c) => c.model === stored) ?? {
        model: stored,
        name: m.model,
        inPerM: null,
        outPerM: null,
      },
      ...(vendorById(m.vendor)?.routed ? reach.slice(0, 6) : reach),
    ];
    for (const r of rows) {
      const id = `${m.vendor}/${r.model}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const cost = perAnswer({ inPerM: r.inPerM, outPerM: r.outPerM });
      // What Auto uses this model for, said as the job it does.
      const tier = routing?.picks.find((p) => p.vendor === m.vendor && p.model === r.model)?.tier;
      const role = tier ? ROLE_BY_TIER[tier] : undefined;
      options.push({
        ...(role ? { role } : {}),
        id,
        label: r.name,
        provider,
        usable: true,
        own: true,
        model: r.model,
        ...(cost ? { cost } : {}),
      });
    }
  }

  // What the keys do NOT reach, each with what unlocks it (2026-12-08: the
  // picker must say "which models are not available to us but can be
  // unlocked, and how"). After the usable rows; never selectable.
  for (const l of routing?.locked ?? []) {
    const id = `${l.vendor}/${l.model}`;
    if (seen.has(id)) continue;
    seen.add(id);
    options.push({
      id,
      label: l.name,
      provider: vendorById(l.vendor)?.label ?? l.vendor,
      usable: false,
      reason: l.reason,
      model: l.model,
      unlockHref: `${MODEL_STORE_PATH}?lab=${vendorById(l.vendor)?.namespaces[0] ?? l.vendor}`,
    });
  }

  const usable = usableChatChain();
  const reachable = new Set(usable.map((l) => `${l.provider.id}/${l.model}`));

  // Walk the CONFIGURED chain, not just the usable one, so a vendor without a
  // key still appears — as locked, with the way out.
  for (const provider of CHAT_CHAIN) {
    const hasKey = Boolean(process.env[provider.keyEnv]);
    for (const model of providerModels(provider)) {
      const id = `${provider.id}/${model}`;
      options.push({
        id: model,
        label: model,
        provider: provider.id,
        usable: hasKey && reachable.has(id),
        ...(hasKey
          ? {}
          : { reason: "This server has no key for it. Add your own key in Settings → AI." }),
      });
    }
  }

  // With own keys, "Auto" starts on the user's first model; without, on the server's.
  const autoStartsAt = own[0]
    ? `${own[0].vendor}/${own[0].model}`
    : usable[0]
      ? `${usable[0].provider.id}/${usable[0].model}`
      : null;

  // With keys, Auto is a decision per turn (lib/models/routing.ts); the row
  // says which model takes the light turns and which the heavy ones.
  const summary =
    own.length > 0 ? autoSummary(routing ?? { stance: "balanced" as const, picks: [] }) : null;

  return jsonOk({
    options,
    autoStartsAt,
    autoSummary: summary,
    addKeyHref: MODEL_STORE_PATH,
  } satisfies LokiModelsResponse);
}
