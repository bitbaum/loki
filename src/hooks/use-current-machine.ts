"use client";

import { useEffect, useState } from "react";

export type CurrentMachineIdentity = {
  machineId: string;
  hostname: string;
};

let cached: CurrentMachineIdentity | null | undefined;
let inflight: Promise<CurrentMachineIdentity | null> | null = null;

function readCurrentMachine(): Promise<CurrentMachineIdentity | null> {
  if (cached !== undefined) return Promise.resolve(cached);
  if (inflight) return inflight;
  const bridge = (
    window as unknown as {
      fleetRunner?: { getMachineIdentity?: () => Promise<CurrentMachineIdentity> };
    }
  ).fleetRunner;
  if (!bridge?.getMachineIdentity) {
    cached = null;
    return Promise.resolve(null);
  }
  inflight = bridge
    .getMachineIdentity()
    .then((id) => {
      cached = id?.machineId ? id : null;
      return cached;
    })
    .catch(() => {
      cached = null;
      return null;
    });
  return inflight;
}

/**
 * Inside Loki Desktop, returns the machineId + hostname of the exact computer
 * you are sitting at right now; returns null in a normal web browser.
 */
export function useCurrentMachine(): CurrentMachineIdentity | null {
  const [identity, setIdentity] = useState<CurrentMachineIdentity | null>(
    cached === undefined ? null : cached,
  );
  useEffect(() => {
    let alive = true;
    void readCurrentMachine().then((id) => {
      if (alive) setIdentity(id);
    });
    return () => {
      alive = false;
    };
  }, []);
  return identity;
}

export function isCurrentMachine(
  identity: CurrentMachineIdentity | null,
  machine: { computer?: string; about?: { key?: string }; name?: string },
): boolean {
  if (!identity) return false;
  if (machine.computer && machine.computer === identity.machineId) return true;
  if (machine.about?.key && machine.about.key === identity.machineId) return true;
  return false;
}
