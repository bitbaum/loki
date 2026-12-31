import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock } from "node:test";

async function main() {
  const home = mkdtempSync(join(tmpdir(), "loki-client-"));
  try {
    process.env.HOME = process.env.PATH = home;
    delete process.env.LOKI_HOME_ZELLIJ_SESSION;
    delete process.env.LOKI_EXECUTOR;
    const bin = join(home, "zellij");
    writeFileSync(bin, "", { mode: 0o700 });
    let running = false;
    let releases = 0;
    Object.assign(globalThis, {
      __fleetExecutor: {
        get: () => (running ? { status: "running" } : null),
        provision: async () => {
          running = true;
        },
        terminate: async () => {
          running = false;
          releases++;
        },
        subscribe: () => () => {},
      },
    });
    const { openHomePty, setHomeViewed } = await import("../../desktop/src/main/home-terminal");
    mock.timers.enable({ apis: ["setTimeout"] });
    const open = () => openHomePty("loki-home");
    await open();
    setHomeViewed(true);
    setHomeViewed(false);
    mock.timers.tick(2000);
    setHomeViewed(true);
    mock.timers.tick(60000);
    assert.equal(releases, 0, "a reconnect keeps the client");
    setHomeViewed(false);
    mock.timers.tick(3001);
    assert.equal(releases, 1, "last viewer releases the client");
    await open();
    mock.timers.tick(45001);
    assert.equal(releases, 2, "an abandoned launch cannot pin the size");
    rmSync(bin);
    await open();
    setHomeViewed(true);
    setHomeViewed(false);
    mock.timers.tick(60000);
    assert.equal(releases, 2, "a plain PTY survives");
    console.log("home-client-release: ok");
  } finally {
    mock.timers.reset();
    rmSync(home, { recursive: true, force: true });
  }
}
void main();
