/**
 * This machine's capacity snapshot v1 (lib/capacity), for the heartbeat. The
 * limits come from the one loader and `admit` from the runner's own admission.
 */
import type { MachineInfo } from '@/lib/machine-info'
import type { ProviderInventoryEntry } from '@/lib/agents/provider-inventory'
import { computeAdmit } from '@/lib/capacity/admit'
import { buildCapacity, engineStates } from '@/lib/capacity/snapshot'
import { loadRunnerLimits, machineConsent } from '@/lib/capacity/limits-file'
import type { CapacitySnapshot } from '@/lib/capacity/schema'
import { isServerRunner } from '@/lib/machines/server-role'
import { laneStanding } from './lane-census'
import { boxMemory } from './session-ends'
import { readHeavyLock } from './session-liveness'
import { listPtyTabs } from './pty-runtime'

/** The cloud builder or a server the person added; else a person's computer. */
const isServer = () =>
  isServerRunner() || (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? '').trim() === 'cloud'

function consent() {
  const loaded = loadRunnerLimits()
  return { loaded, ...machineConsent({ optIn: loaded.optIn, kind: loaded.kind, server: isServer() }) }
}

export async function readCapacity(input: {
  machineId: string
  machine: MachineInfo
  inventory?: readonly ProviderInventoryEntry[]
  queuedHere: number | null
  now?: number
}): Promise<CapacitySnapshot> {
  const now = input.now ?? Date.now()
  const { loaded, kind, optIn } = consent()
  const standing = await laneStanding(now)
  return buildCapacity({
    ...input,
    now,
    kind,
    optIn,
    limits: loaded.limits,
    limitsSource: loaded.source,
    ...standing,
    heavyLock: readHeavyLock(),
    laneMemory: listPtyTabs().flatMap((tab) => {
      const memory = boxMemory(tab)
      return memory ? [{ tab, ...memory }] : []
    }),
  })
}

/** `admit` alone, cheap enough to ask between heartbeats. */
export async function readAdmit(inventory?: readonly ProviderInventoryEntry[]) {
  const { optIn } = consent()
  const { verdict } = await laneStanding()
  const engines = inventory ? engineStates(inventory, Date.now()) : undefined
  return computeAdmit({ optIn, verdict, engines })
}
