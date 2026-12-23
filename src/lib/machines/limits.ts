/**
 * The limits a person sets for a machine's runner on Compute (R76, R137): how
 * much one session may hold, when a new one waits. They travel in the answer
 * to the machine's heartbeat, and the runner reads them at its next check. A
 * limit nobody set stays the machine's own. Pure.
 */
export const LIMIT_FIELDS = [
  {
    id: "sessionMemoryGb",
    label: "Memory one session may hold",
    unit: "GB",
    min: 1,
    max: 64,
    step: 0.5,
    env: "LOKI_BOX_MEMORY_MAX",
    toEnv: (n: number) => `${n}g`,
  },
  {
    id: "minFreeGb",
    label: "Free memory a new session needs",
    unit: "GB",
    min: 0.5,
    max: 64,
    step: 0.5,
    env: "LOKI_LANE_MIN_MEMORY_MB",
    toEnv: (n: number) => String(Math.round(n * 1024)),
  },
  {
    id: "swapPercent",
    label: "Swap used before memory pressure counts",
    unit: "%",
    min: 10,
    max: 100,
    step: 5,
    env: "LOKI_LANE_MAX_SWAP_PERCENT",
    toEnv: String,
  },
  {
    id: "workingMax",
    label: "Sessions working at once",
    unit: "",
    min: 1,
    max: 20,
    step: 1,
    env: "LOKI_LANES_WORKING_MAX",
    toEnv: String,
  },
  {
    id: "liveMax",
    label: "Sessions open at once",
    unit: "",
    min: 1,
    max: 40,
    step: 1,
    env: "LOKI_LANES_LIVE_MAX",
    toEnv: String,
  },
] as const;

export type LimitId = (typeof LIMIT_FIELDS)[number]["id"];
export type MachineLimits = Partial<Record<LimitId, number>>;

export function parseMachineLimits(raw: unknown): MachineLimits {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: MachineLimits = {};
  for (const f of LIMIT_FIELDS) {
    const n = src[f.id];
    if (typeof n === "number" && Number.isFinite(n) && n >= f.min && n <= f.max) out[f.id] = n;
  }
  return out;
}

/** The runner's settings for these limits; null takes a setting away again. */
export function limitsEnv(limits: MachineLimits): Record<string, string | null> {
  return Object.fromEntries(
    LIMIT_FIELDS.map((f) => {
      const n = limits[f.id];
      return [f.env, n === undefined ? null : f.toEnv(n)];
    }),
  );
}
