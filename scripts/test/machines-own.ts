/**
 * Machines, per account (G, 7 Dec 2026): a person's own Hetzner servers in
 * plain words, read-only; Grok and Cursor off until that person turns them
 * on; and the words on the page free of server jargon.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { listHetznerServers, serverPrice, serverSize, toServer } from "@/lib/machines/hetzner";
import { providerFor } from "@/lib/machines/providers";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import { buildPanel, TURN_ON_IN_MACHINES } from "@/lib/agents/provider-auth";
import { MACHINES_COPY } from "@/config/machines";
import { SaveHetznerKeyBody, SetAiToolBody } from "@/lib/machines/ai-tool-body";

const raw = {
  id: 7,
  name: "bitbaum",
  status: "running",
  public_net: { ipv4: { ip: "167.233.22.31" } },
  primary_disk_size: 160,
  server_type: {
    cores: 8,
    memory: 16,
    disk: 160,
    prices: [
      { location: "nbg1", price_monthly: { gross: "20.0000" } },
      { location: "fsn1", price_monthly: { gross: "15.7080" } },
    ],
  },
  datacenter: { location: { name: "fsn1", city: "Falkenstein", country: "DE" } },
};

// One server, in a person's words: place, size, price where it stands.
const s = toServer(raw);
assert.equal(s.place, "Falkenstein, Germany");
assert.equal(serverSize(s), "8 cores · 16 GB memory · 160 GB disk");
assert.equal(
  serverSize({ ...s, gpus: [{ name: "GPU", memoryGb: 24 }] }),
  "8 cores · 16 GB memory · 160 GB disk · GPU 24 GB",
);
assert.equal(serverPrice(s), "€15.71 a month");
assert.equal(s.state, "running");
assert.equal(toServer({ ...raw, status: "starting" }).state, "busy");
assert.equal(toServer({ ...raw, status: "off" }).state, "off");
assert.equal(
  toServer({ ...raw, datacenter: { location: { name: "zzz9", city: "Elsewhere", country: "XX" } } })
    .place,
  "Elsewhere, XX",
);

async function main() {
  const gpuProvider = {
    id: "gpu-provider",
    listServers: async () => ({
      ok: true as const,
      servers: [{ ...s, id: "gpu-1", gpus: [{ name: "GPU", memoryGb: 24 }] }],
    }),
  };
  const gpuResult = await providerFor([gpuProvider], "gpu-provider").listServers(
    "user",
    "credential",
  );
  assert.ok(gpuResult.ok && serverSize(gpuResult.servers[0]!).includes("GPU 24 GB"));
  assert.throws(() => providerFor([gpuProvider], "unknown"), /Unknown compute service/);
  // Read-only: one GET with the key, every page followed; a refused key says so.
  const calls: { url: string; method?: string; auth?: string }[] = [];
  const pages = [
    { servers: [raw], meta: { pagination: { next_page: 2 } } },
    { servers: [{ ...raw, id: 8, name: "gitea-nbg" }], meta: { pagination: { next_page: null } } },
  ];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method,
      auth: (init?.headers as Record<string, string>)?.Authorization,
    });
    return new Response(JSON.stringify(pages[calls.length - 1]), { status: 200 });
  }) as unknown as typeof fetch;
  const listed = await listHetznerServers("k".repeat(64), fake);
  assert.ok(listed.ok);
  assert.deepEqual(listed.ok && listed.servers.map((x) => x.name), ["bitbaum", "gitea-nbg"]);
  assert.equal(calls.length, 2);
  assert.ok(
    calls.every((c) => (c.method ?? "GET") === "GET"),
    "only reads",
  );
  assert.ok(calls.every((c) => c.auth === `Bearer ${"k".repeat(64)}`));
  assert.ok(calls.every((c) => c.url.startsWith("https://api.hetzner.cloud/v1/servers")));

  const refused = await listHetznerServers(
    "x".repeat(64),
    (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch,
  );
  assert.deepEqual(refused, { ok: false, reason: "rejected" });
  const down = await listHetznerServers("x".repeat(64), (async () => {
    throw new Error("ECONNREFUSED");
  }) as unknown as typeof fetch);
  assert.deepEqual(down, { ok: false, reason: "unreachable" });

  // Grok and Cursor: off until this account turns them on; a turned-on tool
  // has no Sign in button Loki cannot honour. Every other session tool is on
  // until the person turns it off.
  const defaults = aiToolsFromSettings({});
  assert.ok(
    defaults.includes("claude") && defaults.includes("codex") && defaults.includes("gemini"),
  );
  assert.ok(!defaults.includes("grok") && !defaults.includes("cursor"));
  assert.ok(aiToolsFromSettings({ aiTools: { grok: true, cursor: false } }).includes("grok"));
  assert.ok(!aiToolsFromSettings({ aiTools: { claude: false } }).includes("claude"));
  const inv = [
    { id: "grok", kind: "cli", installed: true, auth: "oauth" },
  ] as unknown as Parameters<typeof buildPanel>[0];
  const offRow = buildPanel(inv).find((r) => r.id === "grok")!;
  assert.equal(offRow.status.state, "off");
  assert.equal(offRow.note, TURN_ON_IN_MACHINES);
  const onRow = buildPanel(inv, Date.now(), [...defaults, "grok"]).find((r) => r.id === "grok")!;
  assert.equal(onRow.locked, false);
  assert.notEqual(onRow.status.state, "off");
  assert.equal(onRow.canSignIn, false);
  assert.ok(SetAiToolBody.safeParse({ tool: "grok", on: true }).success);
  assert.ok(
    SetAiToolBody.safeParse({ tool: "claude", on: false }).success,
    "every session tool switches",
  );
  assert.ok(!SaveHetznerKeyBody.safeParse({ key: "short" }).success);

  // The page speaks to someone without servers: no Loki-internal words.
  const words = JSON.stringify(MACHINES_COPY);
  for (const jargon of [
    /runner/i,
    /\bbox\b/i,
    /\bengine/i,
    /\bAPI\b(?! token)/,
    /fsn1|cpx|vserver/i,
  ])
    assert.ok(!jargon.test(words), `jargon on the page: ${jargon}`);
  // Every account sees only its own key's servers: the route reads by user.
  const route = fs.readFileSync("src/app/api/machines/route.ts", "utf8");
  assert.match(route, /getHetznerKey\(userId\)/);
  assert.match(route, /computeProvider\("hetzner"\)\.listServers\(userId,/);

  console.log(
    "✓ machines-own: own servers in plain words, read-only; Grok/Cursor per account; no jargon",
  );
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
