/**
 * Closing a lane (lib/agent-execution/lane-close): a container that ignores
 * stop is killed by pid, gVisor's record is deleted, the remove is retried,
 * and "gone" is only ever podman's own answer. Pure: podman is a fake.
 */
import assert from "node:assert/strict";
import { closeLaneContainer, type LaneExec } from "../../src/lib/agent-execution/lane-close";

let n = 0;
const check = async (name: string, fn: () => Promise<void>) => {
  await fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

/** A fake podman whose container obeys only the commands listed in `obeys`. */
function fakePodman(obeys: Array<"stop" | "kill" | "runsc" | "rm" | "rm-storage">, rmAfter = 1) {
  let state: "running" | "exited" | "gone" = "running";
  let rms = 0;
  const calls: string[] = [];
  const exec: LaneExec = async (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "podman" && args[0] === "inspect") {
      return state === "gone"
        ? { ok: false, stdout: "" }
        : { ok: true, stdout: `${state} 4242 4241 abc123\n` };
    }
    if (cmd === "podman" && args[0] === "stop" && obeys.includes("stop")) state = "exited";
    if (cmd === "kill" && obeys.includes("kill")) state = "exited";
    if (cmd === "podman" && args[0] === "rm" && args.includes("--storage")) {
      if (obeys.includes("rm-storage")) state = "gone";
    } else if (cmd === "podman" && args[0] === "rm" && obeys.includes("rm")) {
      rms += 1;
      if (rms >= rmAfter && state !== "running") state = "gone";
    }
    return { ok: true, stdout: "" };
  };
  return { exec, calls };
}

const noSleep = async () => {};

async function main() {
  await check("a container that stops is removed, nothing harsher", async () => {
    const p = fakePodman(["stop", "rm"]);
    const r = await closeLaneContainer("fc-ws-a", { exec: p.exec, sleep: noSleep });
    assert.equal(r.gone, true);
    assert.deepEqual(r.steps, ["stop", "rm -f"]);
    assert.ok(!p.calls.some((c) => c.startsWith("kill")));
  });

  await check("a container that ignores stop is killed by pid, then removed", async () => {
    const p = fakePodman(["kill", "rm"]);
    const r = await closeLaneContainer("fc-ws-a", { exec: p.exec, sleep: noSleep });
    assert.equal(r.gone, true);
    assert.ok(p.calls.includes("kill -9 4242 4241"), p.calls.join("\n"));
    assert.deepEqual(r.steps, ["stop", "kill -9 4242 4241", "rm -f"]);
  });

  await check(
    "under gVisor, a remove that failed deletes runsc's record, then retries",
    async () => {
      const p = fakePodman(["stop", "rm"], 2);
      const r = await closeLaneContainer("fc-ws-a", {
        exec: p.exec,
        sleep: noSleep,
        runscRoot: "/home/ubuntu/.run/runsc",
      });
      assert.equal(r.gone, true);
      assert.deepEqual(r.steps, ["stop", "rm -f", "runsc delete --force", "rm -f (retry 1)"]);
      assert.ok(p.calls.includes("runsc --root=/home/ubuntu/.run/runsc delete --force abc123"));
    },
  );

  await check("a clean exit is podman's to tidy: no runsc delete", async () => {
    const p = fakePodman(["stop", "rm"]);
    await closeLaneContainer("fc-ws-a", {
      exec: p.exec,
      sleep: noSleep,
      runscRoot: "/home/ubuntu/.run/runsc",
    });
    assert.ok(!p.calls.some((c) => c.startsWith("runsc")));
  });

  await check("a remove that needs three tries is retried, with the waits between", async () => {
    const p = fakePodman(["stop", "rm"], 3);
    const waits: number[] = [];
    const r = await closeLaneContainer("fc-ws-a", {
      exec: p.exec,
      sleep: async (ms) => void waits.push(ms),
    });
    assert.equal(r.gone, true);
    assert.deepEqual(waits, [1000, 3000]);
    assert.ok(!r.steps.includes("runsc delete --force")); // not gVisor here
  });

  await check("a container nothing removes is reported as not gone — never swallowed", async () => {
    const p = fakePodman([]);
    const r = await closeLaneContainer("fc-ws-a", { exec: p.exec, sleep: noSleep });
    assert.equal(r.gone, false);
    assert.equal(r.steps.at(-1), "rm --storage");
  });

  await check("one podman's storage still held: the last resort removes it", async () => {
    const p = fakePodman(["kill", "rm-storage"]);
    const r = await closeLaneContainer("fc-ws-a", { exec: p.exec, sleep: noSleep });
    assert.equal(r.gone, true);
  });

  await check("already gone is gone, with no commands but the look", async () => {
    const calls: string[] = [];
    const r = await closeLaneContainer("fc-ws-a", {
      exec: async (cmd, args) => {
        calls.push([cmd, ...args].join(" "));
        return { ok: false, stdout: "" };
      },
    });
    assert.equal(r.gone, true);
    assert.equal(calls.length, 1);
  });

  console.log(`lane-close: ${n} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
