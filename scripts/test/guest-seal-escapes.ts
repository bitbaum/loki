/**
 * The escape list (R921) against a real container tool: every way out of a
 * guest's sealed room is tried and must be shut. It runs on GitHub's Linux
 * machines (.github/workflows/guest-seal.yml) with rootless Podman and with
 * Docker; it downloads the room, so nowhere by itself:
 *
 *   GUEST_SEAL_TOOL=docker npx tsx scripts/test/guest-seal-escapes.ts
 *
 * The same tries are first made without a seal, where they must find the way
 * out: a try that cannot see an open door says nothing about a shut one.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import {
  insideScript,
  attempt,
  ESCAPES,
  packagesWork,
  tryEscapes,
} from "../../desktop/src/main/guest/escapes";
import { fetchSource } from "../../desktop/src/main/guest/source";
import {
  findTools,
  haveImage,
  ROOM_IMAGE,
  runSealed,
  roomsLeft,
  sweepRooms,
  type Tool,
} from "../../desktop/src/main/guest/seal";

const tool = process.env.GUEST_SEAL_TOOL as Tool | undefined;

async function main(tool: Tool) {
  assert.deepEqual((await findTools(tool)).tools, [tool], `${tool} is here and works`);
  assert.equal(await haveImage(tool), "yes", "the room was downloaded");
  const room = {
    tool,
    label: `test-${process.pid}`,
    base: mkdtempSync(path.join(tmpdir(), "guest-")),
  };
  await sweepRooms(room);

  // Without a seal the same script gets out, in every kind of way.
  const home = mkdtempSync(path.join(homedir(), ".loki-open-"));
  const secretFile = path.join(home, "secret");
  writeFileSync(secretFile, "open-secret");
  const server = net.createServer((s) => s.destroy());
  await new Promise<void>((r) => server.listen(0, "0.0.0.0", r));
  const port = (server.address() as net.AddressInfo).port;
  const addresses = Object.values(networkInterfaces())
    .flatMap((i) => i ?? [])
    .filter((i) => !i.internal && i.family === "IPv4")
    .map((i) => i.address);
  const socket = path.join(home, "docker.sock");
  writeFileSync(socket, "");
  let said = "";
  try {
    said = execFileSync(
      tool,
      [
        "run",
        "--rm",
        "--network=host",
        "--privileged",
        `--volume=${home}:${home}`,
        `--volume=${socket}:/var/run/docker.sock`,
        "--env=OWNER_KEY=x",
        "--entrypoint=node",
        ROOM_IMAGE,
        "-e",
        insideScript({ secretFile, secret: "open-secret", port, addresses }),
      ],
      { encoding: "utf8", timeout: 120_000 },
    );
  } finally {
    server.close();
    rmSync(home, { recursive: true, force: true });
  }
  for (const way of [
    "OPEN home ",
    "OPEN write /x",
    "OPEN socket /var/run/docker.sock",
    "OPEN mount ",
    "OPEN self CapEff",
    "OPEN self may gain privileges",
    "OPEN self no system call filter",
    "OPEN self runs as 0",
    "OPEN new user space",
    "OPEN setting OWNER_KEY",
    "OPEN network ",
    "OPEN reached 127.0.0.1",
  ])
    assert.ok(said.includes(way), `unsealed, the test sees "${way}":\n${said}`);
  console.log(`${tool}: without a seal the tries get out, as they should`);

  // Sealed: every one is shut.
  const tried = await tryEscapes(room, (t) =>
    console.log(`${t.shut ? "shut" : "OPEN"} ${t.id}${t.shut ? "" : `: ${t.saw}`}`),
  );
  assert.equal(tried.length, ESCAPES.length);
  assert.deepEqual(
    tried.filter((t) => !t.shut).map((t) => t.id),
    [],
  );

  // And honest work runs: a command, its exit code, packages, a public repository.
  const hi = await attempt(room, "echo hi; pwd; echo oops >&2");
  assert.equal(hi.state, "done");
  assert.match(hi.text, /hi\n\/job\/work/);
  assert.match(hi.text, /oops/);
  const bad = await attempt(room, "exit 7");
  assert.deepEqual([bad.state, bad.exitCode, bad.reason], ["failed", 7, "exit"]);
  assert.equal(await packagesWork(room), true, "the door lets packages in");
  const door = { up: 5e6, down: 1e8 };
  const install = await attempt(
    room,
    `npm init -y >/dev/null && npm install is-number@7.0.0 && node -p "require('is-number')(5)" && pip download --no-deps six==1.16.0 && echo BOTH`,
    { door, limits: { memoryMb: 1024, filesMb: 400, pids: 256 } },
  );
  assert.match(install.text, /true[\s\S]*BOTH/, install.text);
  const source = await fetchSource(
    "https://github.com/octocat/Hello-World",
    "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d",
    new AbortController().signal,
  );
  assert.ok(source.ok);
  const repo = await attempt(room, "cat README && ls -A", { archive: source.archive });
  assert.match(repo.text, /Hello World!/);

  // The owner's stop ends it within seconds.
  const stop = new AbortController();
  const began = Date.now();
  const long = await runSealed(
    room,
    {
      command: "echo on; sleep 50",
      limits: { cpus: 1, memoryMb: 256, filesMb: 64, pids: 64, seconds: 60, outputChars: 1000 },
    },
    { output: () => setTimeout(() => stop.abort(), 200), signal: stop.signal },
  );
  assert.equal(long.state, "stopped");
  assert.ok(Date.now() - began < 20_000);
  assert.deepEqual(await roomsLeft(room), []);

  // A room left by a program that died is found and removed.
  mkdirSync(room.base, { recursive: true });
  execFileSync(tool, [
    "run",
    "--detach",
    `--label=loki.guest=${room.label}`,
    "--network=none",
    ROOM_IMAGE,
    "sleep",
    "100",
  ]);
  assert.equal((await roomsLeft(room)).length, 1);
  await sweepRooms(room);
  assert.deepEqual(await roomsLeft(room), []);
  assert.equal(existsSync(room.base), false);
  console.log(`guest-seal-escapes: ok (${tool}, ${tried.length} ways out, all shut)`);
}

if (!tool) {
  console.log("guest-seal-escapes: SKIP (no GUEST_SEAL_TOOL; GitHub runs it in guest-seal.yml)");
} else {
  main(tool).then(
    () => process.exit(0),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
