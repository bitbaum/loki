/**
 * Drive startRemoteHost and Stop against a local Loki stand-in.
 * Electron is a stand-in so the test can run without a display.
 */
import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LockState } from "../../desktop/src/main/remote-lock";

const home = mkdtempSync(join(tmpdir(), "loki-remote-host-"));
process.env.HOME = home;
// The fake display must never open a real desktop portal on a contributor's session.
delete process.env.WAYLAND_DISPLAY;
mkdirSync(join(home, ".loki"), { recursive: true });
const machine = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
writeFileSync(join(home, ".loki", "machine-id"), `${machine}\n`);
writeFileSync(
  join(home, ".loki", "screen-share.json"),
  JSON.stringify({ show: true, control: false }),
);

let n = 0;
const check = async (name: string, fn: () => Promise<void> | void) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

function fakeElectron() {
  const windows: Array<{ closed: boolean; webContents: EventEmitter }> = [];
  const handlers = new Map<string, (event: { sender: unknown }) => boolean>();
  class BrowserWindow extends EventEmitter {
    closed = false;
    webContents = Object.assign(new EventEmitter(), { send() {} });
    constructor() {
      super();
      windows.push(this);
    }
    isDestroyed() {
      return this.closed;
    }
    close() {
      this.closed = true;
    }
    async loadFile() {}
    async loadURL() {}
  }
  return {
    windows,
    handlers,
    electron: {
      app: { isPackaged: false },
      powerMonitor: new EventEmitter(),
      BrowserWindow,
      dialog: {
        showMessageBox: async () => ({ response: 1 }),
      },
      session: {
        fromPartition: () => ({
          setDisplayMediaRequestHandler() {},
        }),
      },
      desktopCapturer: {
        getSources: async () => [{ id: "screen:0" }],
      },
      screen: {
        getPrimaryDisplay: () => ({ size: { width: 1280, height: 800 } }),
      },
      ipcMain: Object.assign(new EventEmitter(), {
        handle: handlers.set.bind(handlers),
        removeHandler: handlers.delete.bind(handlers),
      }),
    },
  };
}

async function main() {
  const sessionId = "11111111-1111-4111-8111-111111111111";
  let permission = "view";
  let beats = 0;
  let stops = 0;
  let allowViewAway = false;
  let revokeOnRecheck = false;
  let grantChecks = 0;
  let lockState: LockState = "unlocked";
  // What the stand-in says about the request's age, and when it was made.
  let serverAgeMs: number | undefined;
  let createdAgoMs = 0;
  const reasons: string[] = [];
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "GET" && req.url === `/api/remote/sessions/${sessionId}`) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          session: {
            machineId: machine,
            permission,
            stopped: false,
            allowViewAway: allowViewAway && (!revokeOnRecheck || ++grantChecks === 1),
            createdAt: Date.now() - createdAgoMs,
            ...(serverAgeMs === undefined ? {} : { ageMs: serverAgeMs }),
          },
          iceServers: [],
        }),
      );
      return;
    }
    if (req.url?.includes("/signal") && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: ready\ndata: {}\n\n");
      return;
    }
    if (req.url?.includes("/signal") && req.method === "POST") {
      beats++;
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const sent = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        signal?: { type?: string; reason?: string };
      };
      if (sent.signal?.type === "need-consent") reasons.push(String(sent.signal.reason));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "POST" && req.url === `/api/remote/sessions/${sessionId}`) {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        beat?: boolean;
        stop?: boolean;
      };
      if (body.stop) stops++;
      else beats++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  process.env.LOKI_WEB_URL = base;

  const host = await import("../../desktop/src/main/remote-host");
  const fake = fakeElectron();
  host.setRemoteHostElectronForTests(
    fake.electron as unknown as typeof import("electron"),
    async () => lockState,
  );
  const consent = await import("../../desktop/src/main/remote-consent");
  consent.setConsentForTests("allow");

  await check("a foreign Loki address is refused before the session is read", async () => {
    const refused = await host.startRemoteHost(
      "https://evil.example",
      "ck_test",
      sessionId,
      "view",
    );
    assert.equal(refused.ok, false);
    assert.match(refused.error ?? "", /not this computer/);
    assert.equal(host.remoteHostActive(), false);
  });

  await check("startRemoteHost opens a live host for this machine", async () => {
    const started = await host.startRemoteHost(base, "ck_test", sessionId, "view");
    assert.equal(started.ok, true, started.error);
    assert.equal(host.remoteHostActive(), true);
    assert.equal(fake.windows.length >= 1, true);
    for (let i = 0; i < 20 && beats < 1; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(beats >= 1, true, "the host sent its first heartbeat");
  });

  await check("Stop ends the host and tells the server", async () => {
    const stopping = host.stopRemoteHostAndTell();
    assert.equal(host.remoteHostActive(), false, "Stop cannot wait for the network");
    await stopping;
    assert.equal(host.remoteHostActive(), false);
    assert.equal(stops, 1);
    assert.equal(
      fake.windows.every((win) => win.closed),
      true,
    );
  });

  await check("a request that came too late is refused before anybody is asked", async () => {
    let asked = 0;
    consent.setConsentForTests(async () => {
      asked++;
      return "allow";
    });
    try {
      // This computer's clock says the request is new. The server's says it
      // is past the time the asker waits, and the server's counts.
      serverAgeMs = 121_000;
      assert.deepEqual(await host.startRemoteHost(base, "ck_test", sessionId, "view"), {
        ok: false,
        error: "That session is too old to start.",
      });
      assert.equal(asked, 0, "nobody is asked about a request nobody waits for");
      assert.equal(host.remoteHostActive(), false);
      // A clock an hour ahead here refused every request. The server's age
      // decides, so this one starts.
      serverAgeMs = 1_000;
      createdAgoMs = 3_600_000;
      const started = await host.startRemoteHost(base, "ck_test", sessionId, "view");
      assert.equal(started.ok, true, started.error);
      assert.equal(asked, 1);
      // An older server says no age: this computer's own clock is all there is.
      host.stopRemoteHost(sessionId);
      serverAgeMs = undefined;
      assert.equal((await host.startRemoteHost(base, "ck_test", sessionId, "view")).ok, false);
    } finally {
      serverAgeMs = undefined;
      createdAgoMs = 0;
      host.stopRemoteHost(sessionId);
      consent.setConsentForTests("allow");
    }
  });

  await check("a Stop while the question is open closes it and nothing starts", async () => {
    let open = 0;
    let closed = 0;
    // A person who has not answered: the question stays until it is withdrawn.
    consent.setConsentForTests(
      (_ask, withdrawn) =>
        new Promise((resolve) => {
          open++;
          withdrawn?.addEventListener("abort", () => {
            closed++;
            resolve("decline");
          });
        }),
    );
    try {
      reasons.length = 0;
      const windows = fake.windows.length;
      const starting = host.startRemoteHost(base, "ck_test", sessionId, "view");
      for (let i = 0; i < 80 && open < 1; i++) await new Promise((r) => setTimeout(r, 25));
      assert.equal(open, 1, "the person is being asked");
      // A Stop for some other session is not this question's business.
      host.stopRemoteHost("22222222-2222-4222-8222-222222222222");
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(closed, 0, "another session's Stop leaves the question open");
      const began = Date.now();
      host.stopRemoteHost(sessionId);
      assert.deepEqual(await starting, { ok: false, error: "That session ended." });
      assert(Date.now() - began < 1000, "the question closes at once, not when its time runs out");
      assert.equal(closed, 1);
      assert.equal(host.remoteHostActive(), false);
      assert.equal(fake.windows.length, windows, "no capture window was opened");
      // Nobody refused: the asker is not told of a refusal that never happened.
      assert.deepEqual(reasons, ["waiting-host"]);
    } finally {
      consent.setConsentForTests("allow");
    }
  });

  await check("Stop sharing at this computer ends a start that is still on its way", async () => {
    let open = 0;
    let closed = 0;
    consent.setConsentForTests(
      (_ask, withdrawn) =>
        new Promise((resolve) => {
          open++;
          withdrawn?.addEventListener("abort", () => {
            closed++;
            resolve("decline");
          });
        }),
    );
    try {
      const before = stops;
      const windows = fake.windows.length;
      const starting = host.startRemoteHost(base, "ck_test", sessionId, "view");
      for (let i = 0; i < 80 && open < 1; i++) await new Promise((r) => setTimeout(r, 25));
      assert.equal(open, 1, "the person is being asked");
      assert.equal(host.remoteHostActive(), false, "no session is live yet");
      // What the tray's Stop sharing calls. With no live session it used to
      // do nothing, and the start went on to show the screen.
      await host.stopRemoteHostAndTell();
      assert.deepEqual(await starting, { ok: false, error: "That session ended." });
      assert.equal(closed, 1, "the question closes");
      assert.equal(host.remoteHostActive(), false);
      assert.equal(fake.windows.length, windows, "nothing was shown");
      assert.equal(stops, before + 1, "and Loki is told that the session ended");
    } finally {
      consent.setConsentForTests("allow");
    }
  });

  for (const event of ["lock-screen", "suspend"]) {
    await check(event + " ends control immediately", async () => {
      assert.equal((await host.startRemoteHost(base, "ck_test", sessionId, "view")).ok, true);
      fake.electron.powerMonitor.emit(event);
      assert.equal(host.remoteHostActive(), false);
      assert.equal(fake.electron.powerMonitor.listenerCount(event), 0);
    });
  }
  if (process.platform === "linux") {
    await check("only the live host banner can revoke input while viewing continues", async () => {
      const path = process.env.PATH;
      writeFileSync(join(home, "xdotool"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
      process.env.PATH = home + ":" + path;
      permission = "control";
      try {
        assert.equal((await host.startRemoteHost(base, "ck_test", sessionId, "control")).ok, true);
        const revoke = fake.handlers.get("remote-banner-view-only")!;
        const sender = fake.windows.at(-1)!.webContents;
        assert.equal(revoke({ sender: {} }), false);
        assert.equal(revoke({ sender }), true);
        assert.equal(revoke({ sender }), false);
        assert.equal(host.remoteHostActive(), true);
        fake.electron.ipcMain.emit("remote-banner-stop", { sender: {} });
        assert.equal(host.remoteHostActive(), true);
        fake.electron.ipcMain.emit("remote-banner-stop", { sender });
        assert.equal(host.remoteHostActive(), false);
        assert.equal(fake.handlers.size, 0);
      } finally {
        permission = "view";
        process.env.PATH = path;
        host.stopRemoteHost(sessionId);
      }
    });
    await check(
      "an unknown lock state requires local approval even with viewing while away on",
      async () => {
        allowViewAway = true;
        lockState = "unknown";
        consent.setConsentForTests("decline");
        const result = await host.startRemoteHost(base, "ck_test", sessionId, "view");
        assert.deepEqual(result, { ok: false, error: "declined" });
        assert.equal(host.remoteHostActive(), false);
      },
    );

    await check("a locked host rejects even a saved viewing grant", async () => {
      allowViewAway = true;
      lockState = "locked";
      const before = fake.windows.length;
      assert.deepEqual(await host.startRemoteHost(base, "ck_test", sessionId, "view"), {
        ok: false,
        error: "locked",
      });
      assert.equal(fake.windows.length, before);
      assert.equal(host.remoteHostActive(), false);
    });
    await check("a saved grant revoked during setup cannot open the renderer", async () => {
      allowViewAway = true;
      lockState = "unlocked";
      revokeOnRecheck = true;
      const before = fake.windows.length;
      assert.equal((await host.startRemoteHost(base, "ck_test", sessionId, "view")).ok, false);
      assert.equal(grantChecks, 2);
      assert.equal(fake.windows.length, before);
      revokeOnRecheck = false;
    });
    await check("a Linux lock tears down local sharing and posts Stop to the server", async () => {
      lockState = "unlocked";
      allowViewAway = false;
      consent.setConsentForTests("allow");
      assert.equal((await host.startRemoteHost(base, "ck_test", sessionId, "view")).ok, true);
      const before = stops;
      lockState = "locked";
      const deadline = Date.now() + 2000;
      while ((host.remoteHostActive() || stops === before) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(host.remoteHostActive(), false);
      assert.equal(stops, before + 1);
      assert.equal(
        fake.windows.every((win) => win.closed),
        true,
      );
    });
  }
  if (process.platform === "linux") {
    await check(
      "a broken capture program or invalid reply fails without crashing Desktop",
      async () => {
        const input = await import("../../desktop/src/main/remote-input");
        const bin = mkdtempSync(join(home, "bin-"));
        const program = join(bin, "python3");
        const original = process.env;
        try {
          process.env = { ...original, PATH: bin, WAYLAND_DISPLAY: "test-only" };
          delete process.env.APPIMAGE;
          delete process.env.APPDIR;
          const sessionEnv = {
            WAYLAND_DISPLAY: "wayland-1",
            DBUS_SESSION_BUS_ADDRESS: "test",
            GST_PLUGIN_PATH: "/wrapped",
            PYTHONHOME: "/wrapped",
            LD_LIBRARY_PATH: "/wrapped",
          };
          assert.deepEqual(input.portalEnvironment(sessionEnv), sessionEnv);
          const isolated = input.portalEnvironment({ ...sessionEnv, APPIMAGE: "test" });
          assert.equal(isolated.GST_PLUGIN_PATH, undefined);
          assert.equal(isolated.LD_LIBRARY_PATH, undefined);
          assert.equal(isolated.PYTHONHOME, undefined);
          assert.equal(isolated.WAYLAND_DISPLAY, sessionEnv.WAYLAND_DISPLAY);
          assert.equal(isolated.DBUS_SESSION_BUS_ADDRESS, sessionEnv.DBUS_SESSION_BUS_ADDRESS);
          writeFileSync(program, "#!/missing-loki-test-interpreter\n", { mode: 0o700 });
          assert.equal(await input.prepareRemoteView(), false);
          for (const line of [
            "metadata {",
            "metadata null",
            "metadata {}",
            "metadata unexpected",
          ]) {
            writeFileSync(program, "#!/bin/sh\necho '" + line + "'\n");
            assert.equal(await input.prepareRemoteView(), false);
          }
          const logs: string[] = [];
          const warn = console.warn;
          try {
            console.warn = (...args) => logs.push(args.join(" "));
            writeFileSync(
              program,
              `#!/bin/sh
echo 'metadata {"width":640,"height":360,"restore":"test-restore-secret"}'
echo 'Opening PipeWire remote' >&2
echo 'status test failure' >&2
exit 1
`,
            );
            assert.equal(await input.prepareRemoteView(), false);
            assert.equal(input.portalStreamSize(), null);
            assert(logs.some((line) => line.endsWith("Opening PipeWire remote")));
            assert(logs.some((line) => line.endsWith("status test failure")));
            writeFileSync(
              program,
              `#!/bin/sh
echo 'status declined'
`,
            );
            assert.equal(await input.prepareRemoteView(), false);
            assert.equal(input.portalLastStatus(), "declined");
            assert(logs.some((line) => line.endsWith("status declined")));
            assert(!logs.join("").includes("test-restore-secret"));
            // A missing part is named before the desktop asks anybody: the
            // status carries which parts, and nothing else is guessed.
            writeFileSync(
              program,
              `#!/bin/sh
echo 'status missing-parts gst-typelib,gst-pipewire'
exit 3
`,
            );
            assert.equal(await input.prepareRemoteView(), false);
            assert.equal(input.portalLastStatus(), "missing-parts");
            assert.deepEqual(input.portalLastMissing(), ["gst-typelib", "gst-pipewire"]);
            // After the desktop's yes, a capture that stops says so and the
            // wait ends then, not when the first-picture timer runs out.
            const stages: string[] = [];
            const info = console.info;
            console.info = (...args) => stages.push(args.join(" "));
            const began = Date.now();
            try {
              writeFileSync(
                program,
                `#!/bin/sh
echo 'metadata {"width":640,"height":360}'
echo 'stage portal-start 41' >&2
echo 'capture-error pipeline the screen stream ended' >&2
exec sleep 30
`,
              );
              assert.equal(await input.prepareRemoteView(), false);
            } finally {
              console.info = info;
            }
            assert(Date.now() - began < 4000, "a stopped capture is reported at once");
            assert.equal(input.portalLastStatus(), "pipeline");
            assert.deepEqual(input.portalLastMissing(), []);
            // Timings are a record, not a warning.
            assert(stages.some((line) => line.endsWith("stage portal-start 41")));
            assert(!logs.some((line) => line.includes("stage portal-start")));
            assert(logs.some((line) => line.includes("capture-error pipeline")));
          } finally {
            console.warn = warn;
          }
          writeFileSync(
            program,
            `#!/bin/sh
[ "$2" = view ] && [ "$LOKI_PORTAL_RESTORE" = test-restore-secret ] || exit 1
echo 'metadata {"width":640,"height":360}'
printf '\\000\\000\\000\\004\\377\\330\\377\\331'
read -r line
`,
          );
          assert.equal(await input.prepareRemoteView(), true);
          assert.equal(input.portalStreamSize()?.width, 640);
        } finally {
          await input.releaseRemoteInput();
          process.env = original;
        }
      },
    );
  }
  consent.setConsentForTests(null);
  host.setRemoteHostElectronForTests(null);
  server.close();
  console.log(`remote-host-lifecycle: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
