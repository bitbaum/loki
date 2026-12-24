// Sharing one of your own computers (R12.5, R80): who may accept, what each
// side is told, and that no reading, folder or session name of one account
// reaches another.
//
// Run: npx tsx scripts/test/machine-shares.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build } from "esbuild";
import {
  computerSharingOpen,
  guestShare,
  mayAcceptShare,
  ownerShare,
  shareModeOf,
  shareState,
  type ShareRow,
} from "../../src/lib/machines/shares";

const now = Date.parse("2026-12-24T12:00:00Z");
const row = (over: Partial<ShareRow> = {}): ShareRow => ({
  id: "s1",
  ownerUserId: "owner",
  machineId: "aaaaaaaa-1",
  email: null,
  mode: "ask",
  guestUserId: null,
  expiresAt: new Date(now + 86_400_000),
  acceptedAt: null,
  endsAt: null,
  revokedAt: null,
  ...over,
});
const taken = { guestUserId: "guest", acceptedAt: new Date(now - 1000) };
const guest = { userId: "guest", email: "guest@example.test" };
const why = (r: ShareRow, who = guest) => {
  const v = mayAcceptShare(r, who, now);
  return v.ok ? "ok" : v.reason;
};

// Who may accept.
assert.equal(why(row()), "ok", "an open link, once, for whoever comes first");
assert.equal(why(row(), { userId: "owner", email: null }), "own");
assert.equal(why(row({ email: "guest@example.test" })), "ok");
assert.equal(why(row({ email: "Other@example.test" })), "wrong-account");
assert.equal(why(row({ email: "other@example.test" }), { ...guest, email: "" }), "wrong-account");
assert.equal(why(row({ expiresAt: new Date(now) })), "expired");
assert.equal(why(row({ revokedAt: new Date(now) })), "ended");
assert.equal(why(row(taken)), "yours");
assert.equal(shareState(row({ ...taken, endsAt: new Date(now) }), now), "ended", "it had an end");
assert.equal(shareState(row({ ...taken, endsAt: new Date(now + 1) }), now), "active");
assert.equal(
  shareState(row({ ...taken, expiresAt: new Date(now - 1) }), now),
  "active",
  "the date on the link says nothing about a share that was accepted",
);
assert.equal(why(row(taken), { userId: "third", email: null }), "used");
assert.equal(
  why(row({ ...taken, revokedAt: new Date(now) })),
  "ended",
  "withdrawn stays withdrawn",
);
const wrong = mayAcceptShare(row({ email: "other@example.test" }), guest, now);
assert.ok(!wrong.ok && !wrong.message.includes("other@example.test"), "the address is masked");

// A guest account that is gone holds nothing; an unknown mode is the careful one.
assert.equal(shareState(row({ ...taken, guestUserId: null }), now), "ended");
assert.equal(shareModeOf("paid"), "ask");
assert.equal(shareModeOf("idle"), "idle");

// What the guest is told: four things, whatever else the row carries.
const full = {
  ...row(taken),
  machineName: "desk",
  ownerName: "Ana",
  lastSeenAt: new Date(now - 1000),
  info: { hostname: "desk", sessions: ["secret-project"], memTotalMb: 1 },
  aiTools: [{ id: "claude" }],
  runs: true,
  packages: false,
};
assert.deepEqual(guestShare(full, "guest", now), {
  id: "s1",
  name: "desk",
  owner: "Ana",
  online: true,
  runs: true,
  packages: false,
  endsAt: null,
});
assert.equal(guestShare(full, "third", now), null, "another account is told nothing");
assert.equal(guestShare({ ...full, revokedAt: new Date(now) }, "guest", now), null);
assert.equal(guestShare({ ...full, acceptedAt: null }, "guest", now), null);

// What the owner sees: a name, else a masked address, and only live ones.
const mine = (over: Partial<ShareRow>, guestName: string | null = null) =>
  ownerShare({ ...row(over), guestName, guestEmail: null }, now);
assert.equal(mine(taken, "Ben")?.who, "Ben");
assert.equal(mine({})?.who, "Anyone with the link");
assert.doesNotMatch(mine({ email: "someone@example.test" })!.who, /someone@/);
assert.equal(mine({ expiresAt: new Date(now) }), null);
assert.equal(mine({ revokedAt: new Date(now) }), null);

// The route: only a computer of this account can be shared, never Loki Cloud,
// and the answer carries nothing but the shares.
const state = { userId: null as string | null, made: [] as Record<string, unknown>[], rows: [] };
const mocks: Record<string, string> = {
  "@/lib/session": "export async function getSessionUserId() { return state.userId; }",
  "@/db/queries/machines": `export async function getOwnMachine(userId, id) {
    if (userId === 'owner' && id === 'aaaaaaaa-1') return { channel: 'local' };
    if (userId === 'owner' && id === 'cccccccc-3') return { channel: 'cloud' };
    return null; }`,
  "@/db/queries/machine-shares": `
    export async function listSharesByOwner() { return state.rows; }
    export async function listSharesWithGuest() { return []; }
    export async function createMachineShare(i) { state.made.push(i); return { token: 'tok' }; }`,
  "@/lib/demo-guard": "export class DemoBlockedError extends Error {}",
  "@/lib/email": "export function appUrl() { return 'https://loki.example'; }",
};

async function main() {
  const bundled = await build({
    entryPoints: ["src/app/api/machines/shares/route.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: mocks[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} as { POST: (req: unknown) => Promise<Response> } };
  vm.runInNewContext(bundled.outputFiles[0]!.text, {
    module: mod,
    exports: mod.exports,
    require: createRequire(import.meta.url),
    state,
    console,
    process,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
  });
  const share = async (userId: string | null, body: Record<string, unknown>) => {
    state.userId = userId;
    const res = await mod.exports.POST(
      new Request("http://localhost/api/machines/shares", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    return { status: res.status, json: (await res.json()) as { link?: string } };
  };
  assert.equal((await share(null, { computer: "aaaaaaaa-1" })).status, 401);
  // Off unless switched on: an invitation that gives nothing is not offered (R921).
  assert.equal(computerSharingOpen({}), false);
  delete process.env.LOKI_COMPUTER_SHARING;
  assert.equal((await share("owner", { computer: "aaaaaaaa-1" })).status, 403);
  process.env.LOKI_COMPUTER_SHARING = "1";
  assert.equal((await share("third", { computer: "aaaaaaaa-1" })).status, 404);
  assert.equal((await share("owner", { computer: "cccccccc-3" })).status, 404, "never Loki Cloud");
  assert.equal((await share("owner", { computer: "aaaaaaaa-1", mode: "paid" })).status, 400);
  assert.equal(state.made.length, 0, "nothing was made for any of them");
  const ok = await share("owner", { computer: "aaaaaaaa-1" });
  assert.equal(ok.json.link, "https://loki.example/invite/machine/tok");
  assert.equal(state.made[0]!.mode, "ask", "the careful mode unless another is chosen");
  console.log("machine-shares: ok");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
