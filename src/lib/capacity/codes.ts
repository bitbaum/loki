/** The closed word lists of capacity snapshot v1 (./schema). No imports: the runner reads them. */
export const ADMIT_REASONS = [
  "lanes_full",
  "swap_high",
  "mem_low",
  "heavy_lock",
  "engine_missing",
  "offline",
  "opt_in_off",
] as const;
export type AdmitReason = (typeof ADMIT_REASONS)[number];

export const ENGINE_STATES = ["ok", "limited", "out", "missing"] as const;
export type EngineState = (typeof ENGINE_STATES)[number];

export const MACHINE_KINDS = ["server", "laptop", "tlonix", "orbis"] as const;
export type MachineKind = (typeof MACHINE_KINDS)[number];
