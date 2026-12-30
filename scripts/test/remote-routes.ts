/**
 * Request-level checks for pairing, consent, revocation and the host timeout.
 * The handlers run. A missing person, an invented code, a stale ask and a
 * mismatched confirmation are refused by the route itself.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { setPersonActorForTests } from "../../src/lib/remote-auth";
import { setPersonSessionForTests } from "../../src/lib/session";
import {
  createRemoteSession,
  getRemoteSession,
  resetRemoteSessions,
} from "../../src/lib/remote-session-bus";
import { REMOTE_IDLE_MS } from "../../src/lib/remote-session";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const post = (url: string, body: unknown, headers?: Record<string, string>) =>
  new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

async function main() {
  await check("pairing approval refuses a caller who is not a signed-in person", async () => {
    setPersonSessionForTests({ userId: null, fresh: false });
    const { POST } = await import("../../src/app/api/agent-tokens/pair/route");
    const res = await POST(
      post("http://localhost/api/agent-tokens/pair", { code: "BCDF-GHJK", yes: true }),
    );
    assert.equal(res.status, 401);
  });

  if (!process.env.DATABASE_URL) {
    console.log("remote-routes: SKIP database checks (no DATABASE_URL)");
    setPersonSessionForTests(null);
    setPersonActorForTests(null);
    return;
  }

  const { db } = await import("../../src/db");
  const { users, machines, agentTokens, machinePairings } = await import("../../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { startPairing, claimPairing } = await import("../../src/db/queries/machine-pairings");
  const { pairingHash } = await import("../../src/lib/machines/pairing");
  const owner = randomUUID();
  await db.insert(users).values({ id: owner, email: `${owner}@example.test` });

  try {
    await check("an invented pairing code is refused", async () => {
      setPersonSessionForTests({ userId: owner, fresh: true });
      const { POST } = await import("../../src/app/api/agent-tokens/pair/route");
      const res = await POST(
        post("http://localhost/api/agent-tokens/pair", { code: "BCDF-GHJK", yes: true }),
      );
      assert.equal(res.status, 404);
    });

    await check("an expired pairing cannot be claimed", async () => {
      const started = await startPairing("late", true);
      setPersonSessionForTests({ userId: owner, fresh: true });
      const { POST } = await import("../../src/app/api/agent-tokens/pair/route");
      const yes = await POST(
        post("http://localhost/api/agent-tokens/pair", { code: started.code, yes: true }),
      );
      assert.equal(yes.status, 200);
      await db
        .update(machinePairings)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(machinePairings.codeHash, pairingHash(started.code)));
      assert.deepEqual(await claimPairing(started.secret), { state: "over" });
    });

    const machineId = randomUUID();
    const machineKey = `mk_${"ab".repeat(32)}`;
    const { generateToken } = await import("../../src/db/queries/agent-tokens");
    const token = generateToken();
    const [tokenRow] = await db
      .insert(agentTokens)
      .values({ token, label: "desk", userId: owner })
      .returning({ id: agentTokens.id });
    await db.insert(machines).values({
      userId: owner,
      machineId,
      channel: "local",
      hostKeyHash: pairingHash(machineKey),
      hostTokenId: tokenRow!.id,
    });

    await check("a web session alone cannot turn viewing while away on", async () => {
      setPersonSessionForTests({ userId: owner, fresh: false });
      const { POST } = await import("../../src/app/api/machines/[id]/away/route");
      const res = await POST(
        post(`http://localhost/api/machines/${machineId}/away`, { permission: "view", on: true }),
        { params: Promise.resolve({ id: machineId }) },
      );
      assert.equal(res.status, 401);
      const [row] = await db.select().from(machines).where(eq(machines.machineId, machineId));
      assert.equal(row?.allowViewAway, false);
    });

    await check(
      "a fresh sign-in asks the computer, and a mismatched answer is refused",
      async () => {
        setPersonSessionForTests({ userId: owner, fresh: true });
        const away = await import("../../src/app/api/machines/[id]/away/route");
        const asked = await away.POST(
          post(`http://localhost/api/machines/${machineId}/away`, { permission: "view", on: true }),
          { params: Promise.resolve({ id: machineId }) },
        );
        assert.equal(asked.status, 200);
        const [row] = await db.select().from(machines).where(eq(machines.machineId, machineId));
        assert.equal(row?.awayAsk, "view");
        assert.match(row?.awayAskNonce ?? "", /^[0-9a-f]{32}$/);
        const confirm = await import("../../src/app/api/machines/[id]/away/confirm/route");
        const host = {
          authorization: `Bearer ${token}`,
          "x-loki-machine": machineId,
          "x-loki-machine-key": machineKey,
        };
        const wrong = await confirm.POST(
          post(
            `http://localhost/api/machines/${machineId}/away/confirm`,
            { yes: true, permission: "control", nonce: row!.awayAskNonce },
            host,
          ),
          { params: Promise.resolve({ id: machineId }) },
        );
        assert.equal(wrong.status, 409);
        const [still] = await db.select().from(machines).where(eq(machines.machineId, machineId));
        assert.equal(still?.allowViewAway, false);
        const right = await confirm.POST(
          post(
            `http://localhost/api/machines/${machineId}/away/confirm`,
            { yes: true, permission: "view", nonce: row!.awayAskNonce },
            host,
          ),
          { params: Promise.resolve({ id: machineId }) },
        );
        assert.equal(right.status, 200);
        const [on] = await db.select().from(machines).where(eq(machines.machineId, machineId));
        assert.equal(on?.allowViewAway, true);
      },
    );

    await check("turning away viewing off stops the live session", async () => {
      resetRemoteSessions();
      const session = createRemoteSession({
        id: randomUUID(),
        ownerUserId: owner,
        machineId,
        hostKind: "desktop",
        permission: "view",
      });
      setPersonSessionForTests({ userId: owner, fresh: true });
      const { POST } = await import("../../src/app/api/machines/[id]/away/route");
      const res = await POST(
        post(`http://localhost/api/machines/${machineId}/away`, { permission: "view", on: false }),
        { params: Promise.resolve({ id: machineId }) },
      );
      assert.equal(res.status, 200);
      assert.equal(getRemoteSession(session.id)?.stopped, true);
    });

    await check("sign-out ends this person's live sessions", async () => {
      resetRemoteSessions();
      const session = createRemoteSession({
        id: randomUUID(),
        ownerUserId: owner,
        machineId,
        hostKind: "desktop",
        permission: "view",
      });
      setPersonActorForTests({ userId: owner, person: true });
      const { DELETE } = await import("../../src/app/api/remote/sessions/route");
      const res = await DELETE();
      assert.equal(res.status, 200);
      assert.equal(getRemoteSession(session.id)?.stopped, true);
    });

    await check("a host beat on an expired session is refused", async () => {
      resetRemoteSessions();
      const session = createRemoteSession({
        id: randomUUID(),
        ownerUserId: owner,
        machineId,
        hostKind: "desktop",
        permission: "view",
      });
      session.lastBeatAt = Date.now() - REMOTE_IDLE_MS - 5;
      setPersonActorForTests({ userId: null, person: false });
      const route = await import("../../src/app/api/remote/sessions/[id]/route");
      const res = await route.POST(
        post(
          `http://localhost/api/remote/sessions/${session.id}`,
          { beat: true, role: "host" },
          {
            authorization: `Bearer ${token}`,
            "x-loki-machine": machineId,
            "x-loki-machine-key": machineKey,
          },
        ),
        { params: Promise.resolve({ id: session.id }) },
      );
      assert.equal(res.status, 410);
    });
  } finally {
    setPersonSessionForTests(null);
    setPersonActorForTests(null);
    await db.delete(users).where(eq(users.id, owner));
  }

  console.log(`remote-routes: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
