/**
 * Capacity snapshot v1: what one machine can take on right now. The runner
 * builds it (desktop/src/main/capacity.ts), sends it in its heartbeat as
 * `capacity`, and the server validates it here and keeps it with the
 * machine's readings (MachineInfo.capacity).
 *
 * A reading nobody could take is null, never zero. `admit.reason` is a code.
 * The runner imports only the types: this file is the server's validator.
 */
import { z } from "zod";
import { ADMIT_REASONS, ENGINE_STATES, MACHINE_KINDS } from "./codes";

const count = z.number().int().min(0).max(100_000);
const amount = z.number().min(0).max(1e10);
const percent = z.number().min(0).max(100);
const iso = z.iso.datetime({ offset: true });
const word = z.string().max(160);

export const capacitySnapshotSchema = z.object({
  v: z.literal(1),
  machine_id: z.string().min(1).max(64),
  label: word,
  kind: z.enum(MACHINE_KINDS),
  owner_consent: z.boolean(),
  ts: iso,
  lanes: z.object({
    working: count,
    max: count,
    /** Null until the server has told the runner. */
    queued_here: count.nullable(),
  }),
  admit: z.object({ ok: z.boolean(), reason: z.enum(ADMIT_REASONS).nullable() }),
  limits: z.object({
    max_lanes: count,
    max_swap_pct: percent,
    min_mem_avail_mb: amount,
    lane_mem_limit_mb: amount,
  }),
  limits_source: z.enum(["file", "default"]),
  mem: z.object({ total_mb: amount.nullable(), avail_mb: amount.nullable() }),
  swap: z.object({ total_mb: amount.nullable(), used_pct: percent.nullable() }),
  disk: z.object({ free_gb: amount.nullable(), used_pct: percent.nullable() }),
  cpu: z.object({ cores: count, load1: amount.nullable() }),
  gpu: z
    .array(z.object({ name: word, vram_mb: amount.nullable(), free_mb: amount.nullable() }))
    .max(16)
    .nullable(),
  engines: z.record(z.string().max(40), z.object({ state: z.enum(ENGINE_STATES), source: word })),
  heavy_lock: z.object({ tab: word, since: iso }).nullable(),
  lane_mem: z
    .array(z.object({ tab: word, run_id: word.nullable(), rss_mb: amount, limit_mb: amount }))
    .max(100),
});

export type CapacitySnapshot = z.infer<typeof capacitySnapshotSchema>;

/** The snapshot as sent, or null: a bad one reads as unknown. */
export function parseCapacity(raw: unknown): CapacitySnapshot | null {
  const parsed = capacitySnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
