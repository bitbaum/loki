import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock } from "node:test";

const SCREEN = "the home terminal's own screen";

async function main() {
  const home = mkdtempSync(join(tmpdir(), "loki-client-"));
  const realFetch = globalThis.fetch;
  try {
    process.env.HOME = process.env.PATH = home;
    delete process.env.LOKI_HOME_ZELLIJ_SESSION;
    delete process.env.LOKI_EXECUTOR;
    const bin = join(home, "zellij");
    writeFileSync(bin, "", { mode: 0o700 });
    let running = false;
    let releases = 0;
    const attached: Array<{ cols?: number; rows?: number }> = [];
    Object.assign(globalThis, {
      __fleetExecutor: {
        get: () => (running ? { status: "running" } : null),
        provision: async (spec: { cols?: number; rows?: number }) => {
          running = true;
          attached.push({ cols: spec.cols, rows: spec.rows });
        },
        terminate: async () => {
          running = false;
          releases++;
        },
        // What the terminal shows is replayed to whoever asks from the start.
        subscribe: (
          _id: string,
          since: number,
          listener: (e: { kind: string; data?: string }) => void,
        ) => {
          if (running && since === 0) listener({ kind: "output", data: SCREEN });
          return () => {};
        },
      },
    });
    const { bringHomeBack, forgetHomeLetGo, homeLetGo, noteHomeSize, openHomePty, setHomeViewed } =
      await import("../../desktop/src/main/home-terminal");
    mock.timers.enable({ apis: ["setTimeout"] });
    const open = () => openHomePty("loki-home");
    await open();
    setHomeViewed(true);
    setHomeViewed(false);
    mock.timers.tick(2000);
    setHomeViewed(true);
    mock.timers.tick(60000);
    assert.equal(releases, 0, "a reconnect keeps the client");
    // The viewer's phone draws it 48 wide, then is locked.
    noteHomeSize("loki-home", 48, 30);
    noteHomeSize("some-project", 200, 60);
    assert.equal(homeLetGo(), false, "open with a client is not let go");
    setHomeViewed(false);
    mock.timers.tick(3001);
    assert.equal(releases, 1, "last viewer releases the client");
    assert.equal(homeLetGo(), true, "let go, and still the person's open terminal");
    assert.equal(running, false);

    // The phone is unlocked: its stream connects again, and so may a second
    // window in the same moment.
    setHomeViewed(true);
    const before = attached.length;
    const [first, second] = await Promise.all([bringHomeBack(), bringHomeBack()]);
    assert.equal(first && second, true, "a returning viewer brings it back");
    assert.equal(attached.length, before + 1, "attached once, however many windows ask");
    assert.deepEqual(attached.at(-1), { cols: 48, rows: 30 }, "at the size its viewer drew it");
    assert.equal(homeLetGo(), false);
    assert.equal(running, true);
    mock.timers.tick(60000);
    assert.equal(releases, 1, "and it stays while it is viewed");
    assert.equal(await bringHomeBack(), false, "nothing to bring back when it is there");

    // Let go again, and closed by the person meanwhile: it is not brought back.
    setHomeViewed(false);
    mock.timers.tick(3001);
    assert.equal(releases, 2);
    forgetHomeLetGo("some-project");
    assert.equal(homeLetGo(), true, "closing another tab changes nothing");
    forgetHomeLetGo("loki-home");
    assert.equal(homeLetGo(), false, "closed by the person: gone from the list");
    assert.equal(await bringHomeBack(), false);
    assert.equal(running, false);

    await open();
    assert.equal(homeLetGo(), false);
    mock.timers.tick(45001);
    assert.equal(releases, 3, "an abandoned launch cannot pin the size");
    assert.equal(homeLetGo(), true, "and is brought back for the page that asked, when it looks");

    // A window's stream connects while it is let go. It gets the terminal's
    // screen, where it used to get the line that says nothing runs here.
    const frames: string[] = [];
    globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
      frames.push(
        String((JSON.parse(String(init?.body ?? "{}")) as { frame?: string }).frame ?? ""),
      );
      return new Response("{}");
    }) as unknown as typeof fetch;
    const { startPeek, stopPeek } = await import("../../desktop/src/main/peek-streamer");
    startPeek("http://stand-in", "ck_test", "loki-home");
    for (let i = 0; i < 20 && frames.length === 0; i++) await new Promise((r) => setImmediate(r));
    assert.equal(running, true, "the window's stream attaches the client again");
    assert.equal(homeLetGo(), false);
    assert.deepEqual(frames, [SCREEN], "and the window is shown the terminal");
    stopPeek("loki-home");
    mock.timers.tick(3001);
    assert.equal(releases, 4, "its last viewer gone, the client is let go again");
    // The viewer leaves while the client is still being attached: nothing is
    // streamed to nobody.
    startPeek("http://stand-in", "ck_test", "loki-home");
    stopPeek("loki-home");
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    assert.deepEqual(frames, [SCREEN], "no stream for a viewer who already left");
    mock.timers.tick(45001);
    assert.equal(releases, 5);
    rmSync(bin);
    await open();
    setHomeViewed(true);
    setHomeViewed(false);
    mock.timers.tick(60000);
    assert.equal(releases, 5, "a plain PTY survives");
    assert.equal(homeLetGo(), false, "a terminal that keeps its client is never let go");
    console.log("home-client-release: ok");
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
    rmSync(home, { recursive: true, force: true });
  }
}
void main();
