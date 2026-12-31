/**
 * Remote session auth and host lifecycle. Calls the real routes and the
 * host link, not only the pure helpers.
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import {
  canOpenRemoteSession,
  parseRemoteInput,
  remoteSessionExpired,
  signalAllowedForRole,
  REMOTE_IDLE_MS,
} from "../../src/lib/remote-session";
import {
  beatRemoteSession,
  bindHostToken,
  pushSignal,
  remoteChannel,
  setRemoteSessionPermission,
  createRemoteSession,
  getRemoteSession,
  resetRemoteSessions,
  stopRemoteSession,
  takePending,
} from "../../src/lib/remote-session-bus";
import { sseBus } from "../../src/lib/sse-bus";
import { setPersonActorForTests } from "../../src/lib/remote-auth";
import { pairingHash } from "../../src/lib/machines/pairing";
import {
  listenHostSignals,
  postHostBeat,
  watchHostDeadline,
} from "../../desktop/src/main/remote-host-link";
import { linuxKey } from "../../desktop/src/main/remote-input";
import { readFileSync } from "node:fs";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

async function main() {
  await check("the owner signed in as a person may open a session", () => {
    assert.deepEqual(canOpenRemoteSession({ userId: "owner", person: true }, "owner"), {
      ok: true,
    });
  });

  await check("a session with no viewer heartbeat expires", () => {
    resetRemoteSessions();
    const s = createRemoteSession({
      id: "22222222-2222-4222-8222-222222222222",
      ownerUserId: "owner",
      machineId: "m1",
      hostKind: "desktop",
      permission: "view",
    });
    assert.equal(remoteSessionExpired(s, s.lastBeatAt + REMOTE_IDLE_MS + 1), true);
    beatRemoteSession(s.id, "host");
    const afterHost = getRemoteSession(s.id)!;
    assert.equal(
      remoteSessionExpired(afterHost, s.lastBeatAt + REMOTE_IDLE_MS + 1),
      true,
      "a host beat does not keep a viewer-less session alive",
    );
  });

  await check("a browser share beat keeps the session alive", () => {
    resetRemoteSessions();
    const s = createRemoteSession({
      id: "44444444-4444-4444-8444-444444444444",
      ownerUserId: "owner",
      machineId: "browser",
      hostKind: "browser",
      permission: "view",
    });
    const before = s.lastBeatAt;
    beatRemoteSession(s.id, "host");
    const beaten = getRemoteSession(s.id)!;
    assert.ok(beaten.lastBeatAt >= before);
    assert.equal(remoteSessionExpired(beaten, beaten.lastBeatAt + 1_000), false);
  });

  await check("letters and punctuation stay accepted", () => {
    assert.equal(parseRemoteInput({ kind: "key", key: ".", down: true }).ok, true);
    assert.equal(linuxKey("a"), 30);
    assert.equal(signalAllowedForRole("viewer", "offer"), false);
  });

  await check("the portal script selects a screen and refuses stream 0", () => {
    const py = readFileSync("desktop/resources/remote-portal.py", "utf8");
    assert.match(py, /SelectSources/);
    assert.match(py, /screen stream/);
    assert.match(py, /call_with_unix_fd_list_sync/);
    assert.doesNotMatch(py, /get_unix_fd_list/);
    assert.doesNotMatch(py, /NotifyPointerMotionAbsolute[\s\S]{0,80}, 0,/);
  });

  await check("Stop drops input that has not been applied yet", async () => {
    const input = await import("../../desktop/src/main/remote-input");
    const before = input.remoteInputAppliedCount();
    const queued = input.applyRemoteInput({ kind: "clipboard", text: "queued-before-stop" });
    input.dropRemoteInput();
    await queued;
    assert.equal(
      input.remoteInputAppliedCount(),
      before,
      "an event queued before Stop never reaches the computer",
    );
    await input.applyRemoteInput({ kind: "clipboard", text: "after-stop" }).catch(() => {});
    assert.equal(
      input.remoteInputAppliedCount(),
      before + 1,
      "an event after Stop is a new event and can be applied",
    );
  });

  await check("three paired computers isolate all six directions", () => {
    resetRemoteSessions();
    const ownerUserId = randomUUID();
    const machines = Array.from({ length: 3 }, () => ({ id: randomUUID(), token: randomUUID() }));
    const connections = [];
    for (const viewer of machines)
      for (const host of machines) {
        if (viewer === host) continue;
        const id = randomUUID();
        createRemoteSession({
          id,
          ownerUserId,
          hostKind: "desktop",
          machineId: host.id,
          viewerMachineId: viewer.id,
          permission: "view",
        });
        assert(bindHostToken(id, host.token));
        assert(!bindHostToken(id, viewer.token));
        pushSignal(id, "viewer", { type: "offer", sdp: host.id });
        pushSignal(id, "host", { type: "answer", sdp: viewer.id });
        connections.push({ host, viewer, id });
      }
    assert.equal(connections.length, 6);
    for (const { host, viewer, id } of connections) {
      assert.equal(getRemoteSession(id)?.machineId, host.id);
      assert.equal(getRemoteSession(id)?.viewerMachineId, viewer.id);
      assert.deepEqual(takePending(id, "viewer"), [{ type: "offer", sdp: host.id }]);
      assert.deepEqual(takePending(id, "host"), [{ type: "answer", sdp: viewer.id }]);
      assert.equal(getRemoteSession(id)?.permission, "view");
      setRemoteSessionPermission(id, "control");
    }
    resetRemoteSessions();
  });

  await check("a cancelled or aborted viewer leaves no signal listeners", async () => {
    const route = await import("../../src/app/api/remote/sessions/[id]/signal/route");
    const id = randomUUID();
    const channel = remoteChannel(id, "viewer");
    const ownerUserId = randomUUID();
    createRemoteSession({
      id,
      ownerUserId,
      machineId: randomUUID(),
      hostKind: "desktop",
      permission: "view",
    });
    setPersonActorForTests({ userId: ownerUserId, person: true });
    try {
      for (const mode of ["cancel", "abort", "already aborted", "stalled"]) {
        const controller = new AbortController();
        if (mode === "already aborted") controller.abort();
        const response = await route.GET(
          new NextRequest("http://localhost/signal?role=viewer", { signal: controller.signal }),
          { params: Promise.resolve({ id }) },
        );
        assert.equal(response.status, 200);
        assert.equal(sseBus.listenerCount(channel), mode === "already aborted" ? 0 : 1);
        if (mode === "stalled") {
          for (let i = 0; i < 100; i++)
            pushSignal(id, "viewer", { type: "offer", sdp: "test offer" });
        } else if (mode === "cancel") await response.body!.cancel();
        else controller.abort();
        assert.equal(sseBus.listenerCount(channel), 0);
      }
    } finally {
      setPersonActorForTests(null);
      resetRemoteSessions();
    }
  });

  if (!process.env.DATABASE_URL) {
    console.log("remote-session-auth: SKIP routes (no DATABASE_URL)");
  } else {
    const { db } = await import("../../src/db");
    const { users, machines, agentTokens } = await import("../../src/db/schema");
    const { eq } = await import("drizzle-orm");
    const owner = randomUUID();
    const machineId = randomUUID();
    const machineKey = `mk_${"ab".repeat(32)}`;
    const token = `ck_${"cd".repeat(32)}`;
    const other = `ck_${"ef".repeat(32)}`;
    await db.insert(users).values({ id: owner, email: `${owner}@example.test` });
    const [tokenRow] = await db
      .insert(agentTokens)
      .values({ token, label: "desk", userId: owner })
      .returning({ id: agentTokens.id });
    await db.insert(agentTokens).values({ token: other, label: "other", userId: owner });
    await db.insert(machines).values({
      userId: owner,
      machineId,
      channel: "local",
      hostKeyHash: pairingHash(machineKey),
      hostTokenId: tokenRow!.id,
      runnerVersion: "0.8.109",
      info: {
        hostname: "desk",
        platform: "linux",
        cpus: 4,
        load1: 0,
        memTotalMb: 8000,
        memAvailableMb: 4000,
        gpus: [],
        screen: { graphical: true, portal: true },
      },
    });

    const sessionRoute = await import("../../src/app/api/remote/sessions/[id]/route");
    const signalRoute = await import("../../src/app/api/remote/sessions/[id]/signal/route");
    const sessionsRoute = await import("../../src/app/api/remote/sessions/route");

    const hostHeaders = (bearer: string, key?: string) => ({
      authorization: `Bearer ${bearer}`,
      "content-type": "application/json",
      "x-loki-machine": machineId,
      ...(key ? { "x-loki-machine-key": key } : {}),
    });

    try {
      setPersonActorForTests({ userId: null, person: false });
      resetRemoteSessions();
      await check(
        "stopping a session queues hangup for a host that reconnects and records the close",
        async () => {
          resetRemoteSessions();
          const s = createRemoteSession({
            id: "55555555-5555-4555-8555-555555555555",
            ownerUserId: owner,
            machineId: "m1",
            hostKind: "desktop",
            permission: "view",
          });
          pushSignal(s.id, "host", { type: "answer", sdp: "stale answer" });
          pushSignal(s.id, "viewer", { type: "offer", sdp: "stale offer" });
          stopRemoteSession(s.id);
          const { controlAuditEvents } = await import("../../src/db/schema/control-audit-events");
          const { sql } = await import("drizzle-orm");
          // Closing is synchronous, but the audit write is deliberately asynchronous.
          for (let attempt = 0; attempt < 50; attempt++) {
            const rows = await db
              .select({ action: controlAuditEvents.action })
              .from(controlAuditEvents)
              .where(
                sql`${controlAuditEvents.userId} = ${owner} and ${controlAuditEvents.meta}->>'sessionId' = ${s.id}`,
              );
            if (rows.length) {
              assert.deepEqual(rows, [{ action: "close" }]);
              break;
            }
            if (attempt === 49) assert.fail("No session close audit record");
            await new Promise((resolve) => setTimeout(resolve, 40));
          }
          assert.deepEqual(takePending(s.id, "host"), [{ type: "hangup" }]);
          assert.deepEqual(takePending(s.id, "viewer"), [{ type: "hangup" }]);
        },
      );

      const live = createRemoteSession({
        id: randomUUID(),
        ownerUserId: owner,
        machineId,
        hostKind: "desktop",
        permission: "control",
      });

      await check("the paired machine key can host", async () => {
        const res = await sessionRoute.GET(
          new NextRequest(`https://loki.test/api/remote/sessions/${live.id}`, {
            headers: hostHeaders(token, machineKey),
          }),
          { params: Promise.resolve({ id: live.id }) },
        );
        assert.equal(res.status, 200);
      });

      await check("another token on the same account cannot host", async () => {
        const res = await sessionRoute.GET(
          new NextRequest(`https://loki.test/api/remote/sessions/${live.id}`, {
            headers: hostHeaders(other, machineKey),
          }),
          { params: Promise.resolve({ id: live.id }) },
        );
        assert.equal(res.status, 403);
      });

      await check("the pairing token without the machine key cannot host", async () => {
        const res = await sessionRoute.GET(
          new NextRequest(`https://loki.test/api/remote/sessions/${live.id}`, {
            headers: hostHeaders(token),
          }),
          { params: Promise.resolve({ id: live.id }) },
        );
        assert.equal(res.status, 403);
      });

      await check("an expired session is refused before the host is trusted", async () => {
        resetRemoteSessions();
        const stale = createRemoteSession({
          id: randomUUID(),
          ownerUserId: owner,
          machineId,
          hostKind: "desktop",
          permission: "view",
        });
        stale.lastBeatAt = Date.now() - REMOTE_IDLE_MS - 5;
        const res = await sessionRoute.POST(
          new NextRequest(`https://loki.test/api/remote/sessions/${stale.id}`, {
            method: "POST",
            headers: hostHeaders(token, machineKey),
            body: JSON.stringify({ beat: true, role: "host" }),
          }),
          { params: Promise.resolve({ id: stale.id }) },
        );
        assert.equal(res.status, 410);
      });

      await check("a viewer offer is refused by the signal route", async () => {
        resetRemoteSessions();
        const s = createRemoteSession({
          id: randomUUID(),
          ownerUserId: owner,
          machineId,
          hostKind: "desktop",
          permission: "view",
        });
        setPersonActorForTests({ userId: owner, person: true });
        const res = await signalRoute.POST(
          new NextRequest(`https://loki.test/api/remote/sessions/${s.id}/signal`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              role: "viewer",
              signal: { type: "offer", sdp: "v=0\r\no=- 1 1 IN IP4 0.0.0.0" },
            }),
          }),
          { params: Promise.resolve({ id: s.id }) },
        );
        setPersonActorForTests(null);
        assert.equal(res.status, 403);
      });

      await check(
        "opening a desktop session needs the pairing key on the machine row",
        async () => {
          setPersonActorForTests({ userId: owner, person: true });
          const bare = randomUUID();
          await db.insert(machines).values({
            userId: owner,
            machineId: bare,
            channel: "local",
            runnerVersion: "0.8.109",
            info: {
              hostname: "bare",
              platform: "linux",
              cpus: 4,
              load1: 0,
              memTotalMb: 8000,
              memAvailableMb: 4000,
              gpus: [],
              screen: { graphical: true, portal: true },
            },
          });
          const res = await sessionsRoute.POST(
            new NextRequest("https://loki.test/api/remote/sessions", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ machineId: bare, permission: "view", hostKind: "desktop" }),
            }),
          );
          setPersonActorForTests(null);
          assert.equal(res.status, 409);
        },
      );
    } finally {
      setPersonActorForTests(null);
      await db.delete(users).where(eq(users.id, owner));
    }
  }

  await check("a reset stream reconnects and a refused heartbeat ends the host", async () => {
    let streams = 0;
    let beats = 0;
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      if (req.url?.includes("/signal")) {
        streams++;
        if (streams === 1) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write("event: ready\ndata: {}\n\n");
          res.destroy();
          return;
        }
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write('event: signal\ndata: {"type":"hangup"}\n\n');
        res.end();
        return;
      }
      beats++;
      res.writeHead(beats === 1 ? 200 : 410, { "content-type": "application/json" });
      res.end(JSON.stringify(beats === 1 ? { ok: true } : { error: "ended" }));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const addr = server.address();
    const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
    const ac = new AbortController();
    let ended = false;
    const heard: string[] = [];
    await listenHostSignals({
      base,
      headers: { authorization: "Bearer ck_test" },
      sessionId: "sess",
      signal: ac.signal,
      onSignal: (signal) => {
        if (signal.type) heard.push(signal.type);
      },
      onEnded: () => {
        ended = true;
      },
    });
    assert.equal(streams >= 2, true, "the host reconnected after the reset");
    assert.equal(ended, true);
    assert.deepEqual(heard, ["hangup"]);
    assert.equal(await postHostBeat({ base, headers: {}, sessionId: "sess" }), true);
    assert.equal(await postHostBeat({ base, headers: {}, sessionId: "sess" }), false);
    let expired = false;
    const watch = watchHostDeadline({
      startedAt: Date.now() - 1_000,
      lastBeatOk: () => Date.now() - REMOTE_IDLE_MS - 10,
      onExpired: () => {
        expired = true;
      },
      everyMs: 20,
    });
    await new Promise((r) => setTimeout(r, 60));
    watch.stop();
    assert.equal(expired, true);
    server.close();
  });

  console.log(`remote-session-auth: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
