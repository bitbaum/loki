import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getExecutionAccess } from "@/lib/execution-access";
import { getUserById } from "@/db/queries/users";
import { buildPanel } from "@/lib/agents/provider-auth";
import { isPersonTab } from "@/lib/home-terminal";
import { capacityLine } from "@/lib/machine-info";

export const dynamic = "force-dynamic";

export type MachineEngine = {
  id: string;
  label: string;
  /** "signed in", "signed out", "expires 2026-12-11", "not installed", "off". */
  status: string;
  tone: "positive" | "warning" | "neutral";
  /** Why it is not usable, or a warning — one short phrase. */
  note: string | null;
};

export type MachineCard = {
  id: "cloud" | "local";
  name: string;
  /** "Loki Cloud" or "Your computer": what kind of machine this is. */
  kind: string;
  online: boolean;
  /** Not allowed for this account (the cloud during the beta). */
  closed: string | null;
  lastSeen: string | null;
  version: string | null;
  /** "8 cores · 16 GB, 9 GB free · …", or a sentence for a shared machine. */
  capacity: string | null;
  engines: MachineEngine[];
  sessions: string[];
};

/**
 * GET /api/machines — every machine this account can run on, with its
 * engines and sessions (docs/architecture/machines-and-engines.md).
 */
export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [snapshots, presence, access, user] = await Promise.all([
    getRuntimeSnapshots(userId).catch(() => []),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    getExecutionAccess(userId).catch(() => null),
    getUserById(userId).catch(() => null),
  ]);
  const owner = user?.isDefault === true;

  const card = (id: "cloud" | "local"): MachineCard | null => {
    const snap = snapshots.find((s) => s.channel === id) ?? null;
    const cloud = id === "cloud";
    if (!cloud && !snap) return null; // no computer has ever connected
    const closed =
      cloud && access && !access.cloudBuilderAllowed
        ? "Loki Cloud is for invited accounts during the beta."
        : null;
    const engines: MachineEngine[] = closed
      ? []
      : buildPanel(snap?.providerInventory ?? null).map((row) => {
          const entry = snap?.providerInventory?.find((e) => e.id === row.id) ?? null;
          // "Signed in" is what the file says; the probe is a real call. A
          // copied sign-in reads as signed in and fails every call.
          const claimsToWork = row.status.state === "signed_in" || row.status.state === "expires";
          const failing = claimsToWork && entry?.probe && !entry.probe.ok;
          return {
            id: row.id,
            label: row.label,
            status: row.label_status,
            tone: failing ? "warning" : row.tone,
            note: failing ? "its last test failed" : (row.note ?? null),
          };
        });
    const info = snap?.machine ?? null;
    return {
      id,
      name: cloud ? "Loki Cloud" : (info?.hostname ?? "Your computer"),
      kind: cloud ? "Loki's server in Falkenstein" : "Your computer, with Loki Desktop",
      online: cloud ? presence.cloud : presence.local,
      closed,
      lastSeen: snap?.observedAt ? snap.observedAt.toISOString() : null,
      version: snap?.runnerVersion?.replace(/^box-/, "") ?? null,
      // The cloud is shared: its owner sees the server, everyone else what
      // they get of it.
      capacity: cloud
        ? owner && info
          ? capacityLine(info)
          : "Shared; every session runs in its own sealed space"
        : info
          ? capacityLine(info)
          : null,
      engines,
      sessions: (snap?.openTabs ?? []).filter((t) => !isPersonTab(t)),
    };
  };

  const machines = [card("cloud"), card("local")].filter((m): m is MachineCard => m !== null);
  return NextResponse.json({ machines }, { headers: { "Cache-Control": "no-store" } });
}
