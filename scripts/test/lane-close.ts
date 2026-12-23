/**
 * Closing a lane (lib/agent-execution/lane-close): a container that ignores
 * stop is killed by pid, gVisor's record is deleted, the remove is retried,
 * and "gone" is only ever podman's own answer. Pure: podman is a fake.
 */
import assert from "node:assert/strict";
import { closeLaneContainer, type LaneExec } from "../../src/lib/agent-execution/lane-close";
import {
  laneNamesOnHost,
  lanesToReap,
  survivorReason,
} from "../../src/lib/agent-execution/lane-survivors";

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

  // 23 Dec 2026, runner:orangecat: podman had forgotten the container while its
  // monitor and client lived on, and the lane counted as working.
  const ID = "abc123def4567890";
  const lane = "fc-ws-ede9-1a2b3c";
  const leftovers = () => [
    { pid: 11, args: ["/usr/bin/conmon", "--api-version", "1", "-c", ID, "-n", lane] },
    { pid: 12, args: ["podman", "run", "--rm", "--name", lane, "image"] },
    { pid: 13, args: ["runsc-sandbox", `--root=/run/${ID}`, "boot"] },
    { pid: 14, args: ["grep", lane, "runner.log"] },
    { pid: 15, args: ["podman", "inspect", lane] },
    { pid: 16, args: ["/usr/bin/conmon", "-c", "ffff00001111", "-n", "fc-ws-other"] },
  ];

  await check("what outlives podman's record is killed, and only that", async () => {
    let rows = leftovers();
    const calls: string[] = [];
    const r = await closeLaneContainer(lane, {
      exec: async (cmd, args) => {
        calls.push([cmd, ...args].join(" "));
        if (cmd === "kill") rows = rows.filter((p) => !args.includes(String(p.pid)));
        return { ok: false, stdout: "" };
      },
      sleep: noSleep,
      processes: () => rows,
    });
    assert.equal(r.gone, true);
    assert.deepEqual(r.steps, ["already gone", "kill -9 11 12 13 (left over)"]);
    assert.deepEqual(
      rows.map((p) => p.pid),
      [14, 15, 16],
      "a grep, a lookup and another lane are left alone",
    );
  });

  await check("processes that survive even that are not reported as gone", async () => {
    const r = await closeLaneContainer(lane, {
      exec: async () => ({ ok: false, stdout: "" }),
      sleep: noSleep,
      processes: leftovers,
    });
    assert.equal(r.gone, false);
  });

  await check("a lane goes only on evidence that nobody works in it", async () => {
    const lane0 = {
      name: "a",
      held: false,
      ended: false,
      known: true,
      agentAlive: true,
      folderExists: true,
    } as const;
    assert.equal(survivorReason({ ...lane0 }), null, "an agent in its folder stays");
    assert.equal(survivorReason({ ...lane0, agentAlive: null, folderExists: null }), null);
    assert.equal(survivorReason({ ...lane0, held: true, agentAlive: false }), null, "held: never");
    assert.match(survivorReason({ ...lane0, agentAlive: false })!, /no agent/);
    assert.match(survivorReason({ ...lane0, folderExists: false })!, /folder is gone/);
    assert.match(survivorReason({ ...lane0, known: false })!, /podman no longer/);
    assert.match(survivorReason({ ...lane0, ended: true })!, /session ended/);
  });

  await check("and only when the pass before saw it too", async () => {
    const gone = {
      name: "a",
      held: false,
      ended: true,
      known: true,
      agentAlive: null,
      folderExists: null,
    };
    const first = lanesToReap([gone], new Set());
    assert.deepEqual(first.reap, []);
    assert.deepEqual(
      lanesToReap([gone], first.seen).reap.map((l) => l.name),
      ["a"],
    );
  });

  await check("lanes are found by their processes, without asking podman", async () => {
    assert.deepEqual(laneNamesOnHost(leftovers(), "fc-ws-"), [lane, "fc-ws-other"]);
  });

  console.log(`lane-close: ${n} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
