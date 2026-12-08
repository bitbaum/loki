// GET /api/ops/auth — the gate Caddy's forward_auth asks before it serves
// loki.orangecat.ch/ops (src/lib/ops-auth.ts). Six callers, each through the
// real handler with a real Request: only the operator's own browser session
// gets a 2xx, every answer is bodiless, no-store, and carries no CORS header.
import assert from "node:assert/strict";
import { decideOpsAuth, handleOpsAuth, type OpsCaller } from "../../src/lib/ops-auth";

const G = "0b3c3a52-9a7e-4a0e-9c55-1d8f2f1a0001";
const OTHER = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const DEFAULT_USER = "00000000-0000-0000-0000-000000000001"; // is_default, not G

let lookups = 0;
async function ask(caller: OpsCaller, headers: Record<string, string> = {}, opsUserId = G) {
  const req = new Request("http://127.0.0.1:4002/api/ops/auth", { headers });
  const res = await handleOpsAuth(req, {
    resolveCaller: async () => {
      lookups++;
      return caller;
    },
    opsUserId: () => opsUserId,
  });
  const body = await res.text();
  assert.equal(body, "", "no body");
  assert.equal(res.headers.get("cache-control"), "no-store");
  for (const [name] of res.headers)
    assert.ok(!name.startsWith("access-control-"), `no CORS: ${name}`);
  assert.equal(res.headers.get("set-cookie"), null);
  return res.status;
}

async function main() {
  // Signed out.
  assert.equal(await ask(null), 401);

  // A Bearer header is refused before any session is read — even with G's cookie behind it.
  lookups = 0;
  assert.equal(await ask({ userId: G, viaToken: false }, { authorization: "Bearer x" }), 401);
  assert.equal(lookups, 0, "a token never reaches the session lookup");

  // A ck_ agent token, as a Bearer and as any other Authorization scheme.
  assert.equal(
    await ask({ userId: G, viaToken: false }, { authorization: "Bearer ck_abc123" }),
    401,
  );
  assert.equal(await ask(null, { authorization: "ck_abc123" }), 401);
  // A browser session opened WITH a ck_ token (token-session) is the token's power, not G's.
  assert.equal(await ask({ userId: G, viaToken: true }), 403);

  // Another signed-in account.
  assert.equal(await ask({ userId: OTHER, viaToken: false }), 403);

  // The is_default account is not G by being is_default: the gate is the id.
  assert.equal(await ask({ userId: DEFAULT_USER, viaToken: false }), 403);

  // G's browser session.
  assert.equal(await ask({ userId: G, viaToken: false }), 204);
  assert.equal(await ask({ userId: G.toUpperCase(), viaToken: false }), 204);

  // Not configured: nobody, G included.
  assert.equal(await ask({ userId: G, viaToken: false }, {}, ""), 403);

  // A session that cannot be read is no session.
  const broken = await handleOpsAuth(new Request("http://x/api/ops/auth"), {
    resolveCaller: async () => {
      throw new Error("db down");
    },
    opsUserId: () => G,
  });
  assert.equal(broken.status, 401);

  // The verdict alone.
  assert.equal(
    decideOpsAuth({
      hasAuthorization: false,
      caller: { userId: G, viaToken: false },
      opsUserId: ` ${G} `,
    }),
    204,
  );
  assert.equal(
    decideOpsAuth({ hasAuthorization: true, caller: { userId: G, viaToken: false }, opsUserId: G }),
    401,
  );

  console.log(
    "✓ ops-auth: signed out 401, bearer 401, ck_ 401/403, other 403, is_default 403, G 204",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
