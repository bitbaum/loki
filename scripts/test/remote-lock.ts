import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createLockMonitor, readLinuxLockState } from "../../desktop/src/main/remote-lock";

let passed = 0;
async function check(name: string, run: () => Promise<void>) {
  await run();
  passed++;
  console.log(`  ✓ ${name}`);
}

const shortPath = "/ScreenSaver";
const longPath = "/org/freedesktop/ScreenSaver";
const manager = "/org/freedesktop/login1";
const session = manager + "/session/";

async function queryLock(replies: Record<string, string>, id: string, expectedCalls: string[]) {
  const calls: string[] = [];
  const requests: string[][] = [];
  const state = await readLinuxLockState(
    async (request) => {
      requests.push(request);
      const path = request[2];
      calls.push(path);
      if (!(path in replies)) throw new Error("No response");
      return replies[path];
    },
    id,
    42,
  );
  for (const [bus, dest, path, method, ...args] of requests) {
    if (path === shortPath || path === longPath) {
      assert.equal(bus, "--session");
      assert.equal(dest, "--dest=org.freedesktop.ScreenSaver");
      assert.equal(method, "org.freedesktop.ScreenSaver.GetActive");
    } else {
      assert.equal(bus, "--system");
      assert.equal(dest, "--dest=org.freedesktop.login1");
      if (path === manager) {
        assert.equal(method, "org.freedesktop.login1.Manager.GetSessionByPID");
        assert.deepEqual(args, ["uint32:42"]);
      } else {
        assert.equal(method, "org.freedesktop.DBus.Properties.Get");
        assert.deepEqual(args, ["string:org.freedesktop.login1.Session", "string:LockedHint"]);
      }
    }
  }
  assert.deepEqual(calls, expectedCalls);
  return state;
}

async function main() {
  await check("the short screensaver path wins even when it reports unlocked", async () => {
    assert.equal(
      await queryLock({ [shortPath]: "   boolean false\n" }, "c2", [shortPath]),
      "unlocked",
    );
  });
  await check("try the long screensaver path when the short one fails", async () => {
    assert.equal(
      await queryLock({ [longPath]: "   boolean true\n" }, "c2", [shortPath, longPath]),
      "locked",
    );
  });
  await check("use the current logind session and its variant boolean", async () => {
    const path = session + "_32";
    assert.equal(
      await queryLock(
        { [shortPath]: "invalid reply", [path]: "   variant       boolean true\n" },
        "2",
        [shortPath, longPath, path],
      ),
      "locked",
    );
  });
  await check("look up the logind session by PID when the session id fails", async () => {
    const byId = session + "c2";
    const byPid = session + "c3";
    assert.equal(
      await queryLock(
        { [manager]: `   object path "${byPid}"\n`, [byPid]: "   variant       boolean false\n" },
        "c2",
        [shortPath, longPath, byId, manager, byPid],
      ),
      "unlocked",
    );
  });
  await check("skip an unusable id, and report unknown when no source answers", async () => {
    assert.equal(await queryLock({}, "invalid/id", [shortPath, longPath, manager]), "unknown");
  });

  await check("a slow but valid KDE answer still blocks sharing", async () => {
    assert.equal(
      await readLinuxLockState(async () => {
        await delay(220);
        return "boolean true";
      }),
      "locked",
    );
  });

  await check(
    "a failed read after unlock requires fresh approval, even for local sessions",
    async () => {
      const stop = new AbortController();
      let reads = 0;
      const monitor = createLockMonitor(
        async () => {
          if (++reads === 1) return "unlocked";
          throw new Error("bus unavailable");
        },
        () => {},
      );
      assert.equal(await monitor.check(), "unlocked");
      const ended = Promise.withResolvers<void>();
      monitor.watch(false, stop.signal, () => ended.resolve(), 5);
      try {
        await Promise.race([
          ended.promise,
          delay(500).then(() => assert.fail("session survived a failed read")),
        ]);
        assert.equal(reads, 2);
      } finally {
        stop.abort();
      }
    },
  );
  for (const state of ["locked", "unknown"] as const) {
    await check(`polling ends a sharing session on ${state} with an away grant`, async () => {
      const stop = new AbortController();
      let ended = 0;
      let warnings = 0;
      const monitor = createLockMonitor(
        async () => state,
        () => warnings++,
      );
      try {
        await new Promise<void>((resolve, reject) => {
          const deadline = setTimeout(() => reject(new Error("Session did not end")), 500);
          monitor.watch(
            true,
            stop.signal,
            () => {
              ended++;
              clearTimeout(deadline);
              resolve();
            },
            5,
          );
        });
        assert.equal(ended, 1);
        assert.equal(warnings, state === "unknown" ? 1 : 0);
      } finally {
        stop.abort();
      }
    });
  }

  await check(
    "unknown is logged once across start checks and polling, and local consent can continue",
    async () => {
      const stop = new AbortController();
      let warnings = 0;
      let reads = 0;
      let ended = 0;
      const polled = Promise.withResolvers<void>();
      const monitor = createLockMonitor(
        async () => {
          if (++reads === 1) return "unlocked";
          if (reads === 5) polled.resolve();
          return "unknown";
        },
        () => warnings++,
      );
      try {
        assert.equal(await monitor.check(), "unlocked");
        assert.equal(await monitor.check(), "unknown");
        monitor.renewedConsent();
        assert.equal(await monitor.check(), "unknown");
        monitor.watch(false, stop.signal, () => ended++, 5);
        await Promise.race([
          polled.promise,
          delay(500).then(() => assert.fail("Monitor never polled twice")),
        ]);
        assert.equal(warnings, 1);
        assert.equal(ended, 0);
      } finally {
        stop.abort();
      }
    },
  );

  await check(
    "stopping the poller discards an in-flight reply and cancels future reads",
    async () => {
      const stop = new AbortController();
      const started = Promise.withResolvers<void>();
      const reply = Promise.withResolvers<"unknown">();
      let reads = 0;
      let warnings = 0;
      let ended = 0;
      const monitor = createLockMonitor(
        () => {
          reads++;
          started.resolve();
          return reply.promise;
        },
        () => warnings++,
      );
      monitor.watch(true, stop.signal, () => ended++, 5);
      await started.promise;
      stop.abort();
      reply.resolve("unknown");
      await delay(20);
      assert.deepEqual([reads, warnings, ended], [1, 0, 0]);
    },
  );
  console.log(`remote-lock: ${passed} checks passed`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
