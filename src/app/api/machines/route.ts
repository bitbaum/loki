import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getHetznerKey } from "@/db/queries/hetzner-keys";
import { getExecutionAccess } from "@/lib/execution-access";
import { isOperatorId } from "@/lib/auth/operator";
import {
  buildPanel,
  providerAuth,
  type PanelRowView,
  type ProviderAuthState,
} from "@/lib/agents/provider-auth";
import {
  formatRecoveryCountdown,
  isCoolingDown,
  isSpawnBusyDetail,
  limitKind,
  parseAgentCooldown,
} from "@/lib/agent-cooldown";
import { sanitizeMachineInfo } from "@/lib/machine-info";
import { isPersonTab } from "@/lib/home-terminal";
import { capacityLine } from "@/lib/machine-info";
import { openSecret } from "@/lib/secret-box";
import { readAiTools } from "@/lib/machines/ai-tools";
import { hetznerServersFor, serverPrice, serverSize } from "@/lib/machines/hetzner";
import { MACHINES_COPY, SWITCHABLE_AI_TOOLS } from "@/config/machines";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";

export const dynamic = "force-dynamic";

export type MachineTool = {
  id: string;
  label: string;
  /** "Ready", "Ready until 11 Dec", "Not working", "Signed out", "Off"… */
  status: string;
  tone: "positive" | "warning" | "neutral";
  /** What to do about it, in a few words; null when nothing. */
  note: string | null;
  /** This account may switch it on or off (Grok, Cursor). */
  switchable: boolean;
  on: boolean;
};

export type MachineCard = {
  id: "cloud" | "local";
  name: string;
  /** What kind of machine, in a few words. */
  kind: string;
  online: boolean;
  lastSeen: string | null;
  version: string | null;
  /** "8 cores · 16 GB, 9 GB free · …", or a sentence for a shared machine. */
  size: string | null;
  tools: MachineTool[];
  sessions: string[];
};

export type MachineServer = {
  id: number;
  name: string;
  place: string;
  size: string;
  price: string | null;
  state: "running" | "off" | "busy";
  /** Loki runs on this server (its name is a connected machine's). */
  usedByLoki: boolean;
};

export type MachinesResponse = {
  /** operator: owns Loki's computers; invited: may use them directly;
   *  client: the studio builds for them there. */
  role: "operator" | "invited" | "client";
  /** Loki's computers as this account may see them; null for a client. */
  loki: MachineCard | null;
  computer: MachineCard | null;
  servers:
    | { connected: false }
    | { connected: true; ok: true; list: MachineServer[] }
    | { connected: true; ok: false; error: string };
  toolsOn: string[];
};

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function authStatus(s: ProviderAuthState): { status: string; works: boolean } {
  if (s.state === "expires")
    return { status: `Ready until ${DAY.format(new Date(s.expiresAt))}`, works: true };
  if (s.state === "signed_in") return { status: "Ready", works: true };
  if (s.state === "signed_out") return { status: "Signed out", works: false };
  if (s.state === "not_installed") return { status: "Not installed", works: false };
  return { status: "Off", works: false };
}

/**
 * One AI tool's row in a person's words.
 * Signed in and out of limit are different facts. A busy spawn is not
 * "not installed", and a switch that is off still shows the real state —
 * turning it on is a choice, not something Loki does on its own.
 */
function toolRow(
  row: PanelRowView,
  entry: ProviderInventoryEntry | null,
  toolsOn: readonly string[],
  now = Date.now(),
): MachineTool {
  const switchable = (SWITCHABLE_AI_TOOLS as readonly string[]).includes(row.id);
  const on = !switchable || toolsOn.includes(row.id);
  // Locked panel rows say "off" even when the CLI is signed in. A switchable
  // tool shows what the machine actually reported.
  const auth = switchable ? providerAuth(entry) : row.status;
  const base = authStatus(auth);
  const detail = entry?.probe?.detail ?? "";
  const probeFailed = Boolean(entry?.probe && !entry.probe.ok);
  const busy = probeFailed && isSpawnBusyDetail(detail);
  const kind = probeFailed && !busy ? limitKind(detail) : null;
  const observedAt = entry?.probe?.at ? Date.parse(entry.probe.at) : now;
  const cooldown =
    kind === "usage"
      ? parseAgentCooldown(row.id, detail, Number.isFinite(observedAt) ? observedAt : now)
      : null;
  const outOfLimit = Boolean(cooldown && isCoolingDown(cooldown, now));
  const signInAgain = probeFailed && !busy && /sign in|log in|login|unauthor/i.test(detail);

  let status = base.status;
  let tone: MachineTool["tone"] = row.warn ? "warning" : base.works ? "positive" : "neutral";
  let note: string | null = row.warn
    ? (row.note ?? null)
    : auth.state === "signed_out" && !row.canSignIn
      ? "sign in from its terminal"
      : null;

  if (outOfLimit && cooldown) {
    status = "Out of limit";
    tone = "warning";
    note = formatRecoveryCountdown(cooldown, now);
  } else if (signInAgain) {
    status = "Not working";
    tone = "warning";
    note = "sign in again on this machine";
  }

  if (switchable && !on) {
    const hold = "Loki will not use this until you turn it on.";
    note = note ? `${note} ${hold}` : hold;
  }

  return {
    id: row.id,
    label: row.label,
    status,
    tone,
    note,
    switchable,
    on,
  };
}

/**
 * GET /api/machines — the computers this account's work runs on, its own
 * servers, and the AI tools on each (docs/architecture/machines-and-engines.md).
 * Every account sees only its own: its computers, its Hetzner key's servers.
 */
export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [snapshots, presence, access, key, toolsOn] = await Promise.all([
    getRuntimeSnapshots(userId).catch(() => []),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    getExecutionAccess(userId).catch(() => null),
    getHetznerKey(userId).catch(() => null),
    readAiTools(userId).catch(() => []),
  ]);
  const operator = isOperatorId(userId);
  const role: MachinesResponse["role"] = operator
    ? "operator"
    : access?.cloudBuilderAllowed
      ? "invited"
      : "client";

  const card = (id: "cloud" | "local"): MachineCard | null => {
    const snap = snapshots.find((s) => s.channel === id) ?? null;
    const cloud = id === "cloud";
    if (cloud && role === "client") return null;
    if (!cloud && !snap) return null; // no computer has ever connected
    const info = sanitizeMachineInfo((snap as { machine?: unknown } | null)?.machine);
    const sessions = (snap?.openTabs ?? []).filter((t) => !isPersonTab(t));
    const tools = buildPanel(snap?.providerInventory ?? null, Date.now()).map((row) =>
      toolRow(row, snap?.providerInventory?.find((e) => e.id === row.id) ?? null, toolsOn),
    );
    return {
      id,
      name: cloud ? MACHINES_COPY.loki.title : (info?.hostname ?? MACHINES_COPY.computer.title),
      kind: cloud ? "Loki's server in Falkenstein, Germany" : "Your computer, with Loki Desktop",
      // A live session means the machine is here, even when the presence flag lagged.
      online: (cloud ? presence.cloud : presence.local) || sessions.length > 0,
      lastSeen: snap?.observedAt ? snap.observedAt.toISOString() : null,
      version: snap?.runnerVersion?.replace(/^box-/, "") ?? null,
      // Loki's computers are shared: the operator sees the server, an
      // invited account what it gets of it.
      size: cloud
        ? operator && info
          ? capacityLine(info)
          : MACHINES_COPY.loki.shared
        : info
          ? capacityLine(info)
          : null,
      tools,
      sessions,
    };
  };

  let servers: MachinesResponse["servers"] = { connected: false };
  const secret = key ? openSecret(key.sealed) : null;
  if (key && !secret) {
    servers = { connected: true, ok: false, error: MACHINES_COPY.servers.errors.rejected };
  } else if (secret) {
    const list = await hetznerServersFor(userId, secret);
    const hostnames = new Set(
      snapshots
        .map((s) =>
          sanitizeMachineInfo((s as { machine?: unknown }).machine)?.hostname.toLowerCase(),
        )
        .filter(Boolean),
    );
    servers = list.ok
      ? {
          connected: true,
          ok: true,
          list: list.servers.map((s) => ({
            id: s.id,
            name: s.name,
            place: s.place,
            size: serverSize(s),
            price: serverPrice(s),
            state: s.state,
            usedByLoki: hostnames.has(s.name.toLowerCase()),
          })),
        }
      : { connected: true, ok: false, error: MACHINES_COPY.servers.errors[list.reason] };
  }

  const body: MachinesResponse = {
    role,
    loki: card("cloud"),
    computer: card("local"),
    servers,
    toolsOn,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
