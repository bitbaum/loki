/**
 * The servers a person rents (lib/machines/own-servers): the name and note
 * they gave one of Hetzner's, one at another company as they typed it, and
 * what is said when something typed cannot be right.
 *
 * Run: npx tsx scripts/test/own-servers.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  formOf,
  hetznerView,
  readServerForm,
  readServerKey,
  rentedOnly,
  serverCloudInitYaml,
  serverInstallCommand,
  serverKey,
  serverNameTaken,
  serverSshConnectCommand,
  typedServers,
} from "@/lib/machines/own-servers";

const none = {
  name: null,
  note: null,
  company: null,
  place: null,
  cores: null,
  memoryGb: null,
  diskGb: null,
  graphics: null,
  priceCents: null,
  currency: null,
};
const gitea = {
  id: 176,
  name: "gitea",
  place: "Nuremberg, Germany",
  cores: 2,
  memoryGb: 4,
  diskGb: 40,
  state: "running" as const,
  monthlyEur: 5.93,
  ipv4: "10.0.0.1",
};
const alone = { usedByLoki: false, machineKey: null };

// An address leads back to its server, and nothing else is one.
assert.deepEqual(readServerKey(serverKey("hetzner", 176)), { provider: "hetzner", id: "176" });
assert.deepEqual(readServerKey("own:ab-1"), { provider: "own", id: "ab-1" });
for (const bad of ["cloud", "legacy:local", "own:", "aws:1", "own:a/b", "own:a b"])
  assert.equal(readServerKey(bad), null, bad);

// Hetzner's name until the person has one of their own; then both are known.
const plain = hetznerView(gitea, [], alone);
assert.equal(plain.name, "gitea");
assert.equal(plain.ownName, null);
assert.equal(plain.price, "€5.93 a month");
const said = [
  { ...none, provider: "hetzner" as const, serverId: "176", name: "Forge", note: "Standby" },
  { ...none, provider: "hetzner" as const, serverId: "9", name: "Other" },
];
const named = hetznerView(gitea, said, alone);
assert.deepEqual([named.name, named.ownName, named.note], ["Forge", "gitea", "Standby"]);
// Its internet address is nobody's business on a page.
assert.ok(!JSON.stringify(named).includes("10.0.0.1"));

// A name is one server's, whatever its capitals; a server keeps its own.
assert.equal(serverNameTaken(said, "hetzner:9", "forge"), true);
assert.equal(serverNameTaken(said, "hetzner:176", "Forge"), false);

// Only the name is needed. A comma is a decimal point.
const typed = { ...formOf(null), name: " GPU box ", memoryGb: "0,5", price: "12,50" };
const read = readServerForm({ ...typed, currency: "CHF", cores: "8", graphics: "RTX 4000" });
assert.ok(read.ok);
assert.equal(read.fields.name, "GPU box");
assert.equal(read.fields.memoryGb, 0.5);
assert.equal(read.fields.priceCents, 1250);
const bare = readServerForm({ ...formOf(null), name: "Box" });
assert.ok(bare.ok && bare.fields.currency === null && bare.fields.cores === null);

const wrong = (over: object) => {
  const r = readServerForm({ ...formOf(null), name: "Box", ...over });
  return r.ok ? "" : r.error;
};
assert.match(wrong({ name: " " }), /Give the server a name/);
assert.match(wrong({ cores: "2.5" }), /Cores must be a whole number/);
assert.match(wrong({ diskGb: "lots" }), /Disk must be/);
assert.match(wrong({ price: "-3" }), /The price must be/);
assert.match(wrong({ price: "3", currency: "XXX" }), /currency/);

// What was typed is what is shown and what the form opens with again; never "On".
const [mine, ...rest] = typedServers([
  ...said,
  { provider: "own" as const, serverId: "x1", ...read.fields },
]);
assert.equal(rest.length, 0);
assert.ok(mine);
assert.equal(mine.key, "own:x1");
assert.equal(mine.state, "unknown");
assert.equal(mine.size, "8 cores · 0.5 GB memory");
assert.match(mine.price ?? "", /^CHF.12\.50 a month$/);
const again = readServerForm(formOf(mine.fields));
assert.ok(again.ok);
assert.deepEqual(again.fields, read.fields);
const [free] = typedServers([
  { ...none, provider: "own", serverId: "f", name: "Free", priceCents: 0, currency: "EUR" },
]);
assert.equal(free?.price, "Free");

// A server whose machine has a card already is not listed a second time (R75).
const cloud = hetznerView({ ...gitea, id: 1 }, [], { usedByLoki: true, machineKey: "cloud" });
const list = { connected: true as const, ok: true, list: [cloud, plain] };
assert.deepEqual(rentedOnly({ servers: list, typedServers: [mine] }), [plain, mine]);
assert.deepEqual(rentedOnly({ servers: { connected: false } }), []);

// Every read and write names the account.
const queries = fs.readFileSync("src/db/queries/own-servers.ts", "utf8");
assert.equal(queries.match(/\.where\(/g)?.length, 3);
assert.equal(queries.match(/\.where\((one\(userId|eq\(ownServers\.userId, userId)/g)?.length, 3);

// Guided server connect commands strictly validate IPv4 (no shell injection).
assert.equal(
  serverInstallCommand("https://loki.orangecat.ch/"),
  "curl -fsSL https://loki.orangecat.ch/api/agent/install | node - init",
);
assert.equal(
  serverSshConnectCommand("167.233.22.31", "https://loki.orangecat.ch"),
  "ssh -t root@167.233.22.31 'curl -fsSL https://loki.orangecat.ch/api/agent/install | node - init'",
);
assert.equal(serverSshConnectCommand("167.233.22.31; rm -rf /", "https://loki.orangecat.ch"), null);
assert.equal(serverSshConnectCommand("999.1.1.1", "https://loki.orangecat.ch"), null);
assert.match(serverCloudInitYaml("https://loki.orangecat.ch"), /^#cloud-config\n/);

console.log("own-servers: ok");
