import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getHetznerKey } from "@/db/queries/hetzner-keys";
import { getExecutionAccess } from "@/lib/execution-access";
import { isOperatorId } from "@/lib/auth/operator";
import { buildPanel, type PanelRowView } from "@/lib/agents/provider-auth";
import { isPersonTab } from "@/lib/home-terminal";
import { busyLine, capacityLine, workLabel, type WorkItem } from "@/lib/machine-info";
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
  /** The one thing to do about it, in a few words; null when nothing. */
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
  /** "Very busy · load 20 on 4 cores", from its last report. */
  busy: string | null;
  /** Heavy work taking turns here: what runs now and what waits, oldest
   *  first, in words; null where the machine has no queue. */
  queue: { running: QueueItem | null; waiting: QueueItem[] } | null;
};

export type QueueItem = { what: string; since: string };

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

const queueItem = (w: WorkItem): QueueItem => ({ what: workLabel(w.label), since: w.since });

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** One AI tool's row in a person's words (the panel speaks to operators). */
function toolRow(
  row: PanelRowView,
  entry: ProviderInventoryEntry | null,
  toolsOn: readonly string[],
): MachineTool {
  const switchable = (SWITCHABLE_AI_TOOLS as readonly string[]).includes(row.id);
  const on = !switchable || toolsOn.includes(row.id);
  const s = row.status;
  const works = s.state === "signed_in" || s.state === "expires";
  // "Signed in" is what the file says; the probe is a real call. A copied
  // sign-in reads as signed in and fails every call.
  const failing = works && entry?.probe && !entry.probe.ok;
  if (switchable && !on)
    return {
      id: row.id,
      label: row.label,
      status: "Off",
      tone: "neutral",
      note: null,
      switchable,
      on,
    };
  if (failing)
    return {
      id: row.id,
      label: row.label,
      status: "Not working",
      tone: "warning",
      note: "sign in again in this machine's terminal",
      switchable,
      on,
    };
  const status =
    s.state === "expires"
      ? `Ready until ${DAY.format(new Date(s.expiresAt))}`
      : s.state === "signed_in"
        ? "Ready"
        : s.state === "signed_out"
          ? "Signed out"
          : s.state === "not_installed"
            ? "Not installed"
            : "Off";
  // Grok and Cursor sign in on the machine itself: say where.
  const signInHere =
    s.state === "signed_out" && !row.canSignIn ? "sign in from its terminal" : null;
  return {
    id: row.id,
    label: row.label,
    status,
    tone: row.warn ? "warning" : works ? "positive" : "neutral",
    // "Ready until 11 Dec" already says when; "sign in again soon" beside it
    // said it twice (G, 8 Dec 2026). A Gemini API key is still worth a word.
    note: row.warn && s.state !== "expires" ? (row.note ?? null) : signInHere,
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
    const info = snap?.machine ?? null;
    const tools = buildPanel(snap?.providerInventory ?? null, Date.now(), toolsOn).map((row) =>
      toolRow(row, snap?.providerInventory?.find((e) => e.id === row.id) ?? null, toolsOn),
    );
    return {
      id,
      name: cloud ? MACHINES_COPY.loki.title : (info?.hostname ?? MACHINES_COPY.computer.title),
      kind: cloud ? "Loki's server in Falkenstein, Germany" : "Your computer, with Loki Desktop",
      online: cloud ? presence.cloud : presence.local,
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
      sessions: (snap?.openTabs ?? []).filter((t) => !isPersonTab(t)),
      // Load is the operator's to see on Loki's shared server.
      busy: info && (!cloud || operator) ? busyLine(info) : null,
      queue:
        info?.work && (!cloud || operator)
          ? {
              running: info.work.running ? queueItem(info.work.running) : null,
              waiting: info.work.waiting.map(queueItem),
            }
          : null,
    };
  };

  let servers: MachinesResponse["servers"] = { connected: false };
  const secret = key ? openSecret(key.sealed) : null;
  if (key && !secret) {
    servers = { connected: true, ok: false, error: MACHINES_COPY.servers.errors.rejected };
  } else if (secret) {
    const list = await hetznerServersFor(userId, secret);
    const hostnames = new Set(
      snapshots.map((s) => s.machine?.hostname?.toLowerCase()).filter(Boolean),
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
