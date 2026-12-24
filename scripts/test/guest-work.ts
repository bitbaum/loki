// Guest work (R921), without a container: what a job may name, what the seal
// asks for and how it is read back, and what the door to the package stores
// lets through. The escapes themselves: scripts/test/guest-seal-escapes.ts.
//
// Run: npx tsx scripts/test/guest-work.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import tls from "node:tls";
import { archiveUrl, isGuestRef, parseGuestRepo } from "../../src/lib/guest-work/contract";
import {
  helloName,
  isPublicAddress,
  packageDoor,
  type DoorOptions,
} from "../../desktop/src/main/guest/door";
import { fetchSource } from "../../desktop/src/main/guest/source";
import { isIdle } from "../../desktop/src/main/guest/idle";
import {
  createArgs,
  limitsFor,
  ROOM_IMAGE,
  sealProblems,
  stricterFilter,
  type SealLimits,
} from "../../desktop/src/main/guest/seal";

// Addresses of repositories.
const at = (raw: string) => {
  const r = parseGuestRepo(raw);
  return r && `${r.host}/${r.path}`;
};
assert.equal(at("https://github.com/bitbaum/loki.git"), "github.com/bitbaum/loki");
assert.equal(at("GitHub.com/bitbaum/loki/"), "github.com/bitbaum/loki");
assert.equal(at("https://gitlab.com/a/b/c"), "gitlab.com/a/b/c");
for (const bad of [
  "https://user:pass@github.com/a/b",
  "https://github.com:8443/a/b",
  "https://github.com/a/b?token=x",
  "https://github.com/a",
  "https://github.com/a/b/c",
  "https://github.com/../b",
  "https://github.com/a/..",
  "https://evil.example/a/b",
  "https://github.com.evil.example/a/b",
  "http://github.com/a/b",
  "file:///etc/passwd",
  "git@github.com:a/b",
  "https://127.0.0.1/a/b",
])
  assert.equal(at(bad), null, bad);
for (const good of ["main", "feat/x", "v1.2.3", "0a1b2c3"]) assert.ok(isGuestRef(good), good);
for (const bad of ["", "-x", "/x", "a..b", "a//b", "a/", "a b", "a?b", "a#b", "a%2e"])
  assert.equal(isGuestRef(bad), false, bad);
assert.equal(
  archiveUrl(parseGuestRepo("github.com/a/b")!, null),
  "https://codeload.github.com/a/b/tar.gz/HEAD",
);

// Public addresses only, and never this computer's own.
for (const a of ["1.1.1.1", "104.16.0.1", "2606:4700::1111"]) assert.ok(isPublicAddress(a, []), a);
for (const a of [
  "0.0.0.0",
  "10.1.2.3",
  "100.64.0.1",
  "127.0.0.1",
  "169.254.169.254",
  "172.16.0.1",
  "172.31.255.255",
  "192.168.1.1",
  "198.18.0.1",
  "224.0.0.1",
  "255.255.255.255",
  "::",
  "::1",
  "::ffff:127.0.0.1",
  "::ffff:10.0.0.1",
  "64:ff9b::a00:1",
  "fe80::1",
  "fd00:ec2::254",
  "2002:7f00:1::",
  "2001:db8::1",
  "localhost",
  "",
])
  assert.equal(isPublicAddress(a, []), false, a);
assert.equal(isPublicAddress("1.1.1.1", ["1.1.1.1"]), false, "this computer's public address");

// What a guest gets, and too small a computer.
const job = { seconds: 60, pids: 10, outputChars: 10 };
assert.equal(limitsFor({ cpus: 8, totalMb: 32_000, freeMb: 20_000 }, job)?.memoryMb, 6144);
assert.equal(limitsFor({ cpus: 8, totalMb: 32_000, freeMb: 3_000 }, job)?.memoryMb, 1976);
assert.equal(limitsFor({ cpus: 1, totalMb: 32_000, freeMb: 20_000 }, job)?.cpus, 1);
assert.equal(limitsFor({ cpus: 8, totalMb: 32_000, freeMb: 1_500 }, job), null);

// Idle only on proof.
const idle = { power: "ac" as const, load: 0.5, cpus: 8, working: false, away: true };
assert.equal(isIdle(idle), true);
assert.equal(isIdle({ ...idle, power: null }), false, "unknown power is not wall power");
assert.equal(isIdle({ ...idle, power: "battery" }), false);
assert.equal(isIdle({ ...idle, load: 3 }), false);
assert.equal(isIdle({ ...idle, working: true }), false);
assert.equal(isIdle({ ...idle, away: false }), false);

// The seal: what is asked for, and that a missing part is seen.
const limits: SealLimits = { ...job, cpus: 1, memoryMb: 512, filesMb: 96 };
for (const tool of ["podman", "docker"] as const) {
  const args = createArgs({ tool, label: "m", base: "/b" }, "n", "/b/1", {
    command: "echo --privileged; $(id)",
    limits,
  });
  const image = args.indexOf(ROOM_IMAGE);
  const flags = args.slice(0, image);
  for (const must of [
    "--network=none",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--read-only",
    "--user=65534:65534",
    "--memory=512m",
    "--memory-swap=512m",
    "--pids-limit=10",
    "--log-driver=none",
    "--env=HTTPS_PROXY=",
    "--env=https_proxy=",
  ])
    assert.ok(flags.includes(must), `${tool} ${must}`);
  assert.ok(
    !flags.some(
      (f) => /privileged(?!\w)|sock|--volume|-v$|--device|--gpus/.test(f) && !f.includes("no-new"),
    ),
  );
  assert.ok(
    flags
      .filter((f) => f.startsWith("--mount"))
      .every((f) => f.includes("src=/b/1/") && f.endsWith(",readonly")),
  );
  assert.ok(
    args.slice(image).includes("echo --privileged; $(id)"),
    "the command is one word, after the image",
  );
}
// Podman's filter loses what Docker's refuses, wherever it was allowed.
const filter = stricterFilter({
  defaultAction: "SCMP_ACT_ERRNO",
  syscalls: [
    { names: ["read", "unshare", "clone"], action: "SCMP_ACT_ALLOW" },
    { names: ["mount"], action: "SCMP_ACT_ALLOW" },
  ],
});
assert.equal(filter.defaultAction, "SCMP_ACT_ERRNO");
assert.deepEqual(
  filter.syscalls!.map((r) => [r.names!.join(), r.action, r.args !== undefined]),
  [
    ["read", "SCMP_ACT_ALLOW", false],
    ["clone", "SCMP_ACT_ALLOW", true],
    ["clone3", "SCMP_ACT_ERRNO", false],
  ],
);

const made = () => ({
  Config: { User: "65534:65534", Env: ["PATH=/bin", "HOME=/job/home", "HTTP_PROXY="] },
  HostConfig: {
    NetworkMode: "none",
    Privileged: false,
    ReadonlyRootfs: true,
    CapAdd: null,
    CapDrop: ["ALL"],
    SecurityOpt: ["no-new-privileges"],
    Memory: 512 * 1024 * 1024,
    MemorySwap: 512 * 1024 * 1024,
    PidsLimit: 10,
    NanoCpus: 1e9,
    PidMode: "",
    IpcMode: "private",
    Devices: [],
  } as Record<string, unknown>,
  Mounts: [{ Type: "bind", Source: "/b/1/door", Destination: "/door", RW: false }],
});
assert.deepEqual(sealProblems(made(), "/b/1", limits), []);
for (const [name, broken] of Object.entries({
  network: { NetworkMode: "bridge" },
  privileged: { Privileged: true },
  "read-only": { ReadonlyRootfs: false },
  capabilities: { CapAdd: ["SYS_ADMIN"] },
  "new-privileges": { SecurityOpt: [] },
  filters: { SecurityOpt: ["no-new-privileges", "seccomp=unconfined"] },
  devices: { Devices: [{ PathOnHost: "/dev/kvm" }] },
  PidMode: { PidMode: "host" },
  UsernsMode: { UsernsMode: "host" },
  memory: { Memory: 0 },
  processes: { PidsLimit: 0 },
})) {
  const one = made();
  Object.assign(one.HostConfig, broken);
  assert.deepEqual(sealProblems(one, "/b/1", limits), [name]);
}
for (const mount of [
  { Type: "bind", Source: "/home/me", Destination: "/x", RW: false },
  { Type: "bind", Source: "/b/1/door", Destination: "/door", RW: true },
  { Type: "volume", Source: "/b/1/door", Destination: "/door", RW: false },
])
  assert.deepEqual(sealProblems({ ...made(), Mounts: [mount] }, "/b/1", limits), ["folders"]);
const leaky = made();
leaky.Config.Env.push("AWS_SECRET=x");
assert.deepEqual(sealProblems(leaky, "/b/1", limits), ["environment"]);
assert.ok(sealProblems({}, "/b/1", limits).length > 5, "an empty answer proves nothing");

/** The first bytes a real TLS client sends. */
const firstBytes = (servername: string) =>
  new Promise<Buffer>((resolve) => {
    const server = net.createServer((s) => {
      s.once("data", (d) => {
        s.destroy();
        server.close();
        resolve(d);
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      tls.connect({ host: "127.0.0.1", port, servername }).on("error", () => undefined);
    });
  });

async function doorTests() {
  const hello = await firstBytes("registry.npmjs.org");
  assert.equal(helloName(hello), "registry.npmjs.org");
  assert.equal(helloName(hello.subarray(0, 40)), "more");
  assert.equal(helloName(Buffer.from("GET / HTTP/1.1\r\n\r\n")), null);
  assert.equal(helloName(await firstBytes("")), null, "no name asked for");
  for (let i = 5; i < hello.length; i += 7) {
    const bent = Buffer.from(hello);
    bent[i] = bent[i]! ^ 0xff;
    helloName(bent); // Never throws, whatever comes.
  }

  const dir = mkdtempSync(path.join(tmpdir(), "door-"));
  // A store: it answers whatever it is sent.
  let reached = 0;
  const store = net.createServer((s) => {
    reached++;
    s.on("error", () => undefined);
    s.once("data", () => s.write("STORE"));
  });
  await new Promise<void>((r) => store.listen(0, "127.0.0.1", r));
  const port = (store.address() as net.AddressInfo).port;
  let n = 0;
  const ask = async (target: string, first: Buffer, over: Partial<DoorOptions> = {}) => {
    const socket = path.join(dir, `s${n++}`);
    const door = packageDoor({
      up: 100_000,
      down: 100_000,
      lookup: async () => ["104.16.0.1"],
      connect: () => net.connect(port, "127.0.0.1"),
      ...over,
    });
    await door.listen(socket);
    const said = await new Promise<string>((resolve) => {
      let text = "";
      const req = http.request({ socketPath: socket, method: "CONNECT", path: target });
      const done = () => resolve(text);
      req.on("connect", (res, s) => {
        text = String(res.statusCode);
        s.on("data", (d: Buffer) => {
          text += ` ${d.toString()}`;
          s.destroy();
        });
        s.on("close", done);
        s.on("error", done);
        if (res.statusCode === 200) s.write(first);
      });
      req.on("error", done);
      req.end();
    });
    door.close();
    return said;
  };
  assert.equal(await ask("registry.npmjs.org:443", hello), "200 STORE");
  assert.equal(reached, 1);
  assert.equal(await ask("example.com:443", hello), "403");
  assert.equal(await ask("registry.npmjs.org:80", hello), "403");
  assert.equal(await ask("127.0.0.1:443", hello), "403");
  assert.equal(await ask("registry.npmjs.org.example.com:443", hello), "403");
  const other = await firstBytes("example.com");
  assert.equal(await ask("registry.npmjs.org:443", other), "200", "another name behind the store");
  assert.equal(await ask("registry.npmjs.org:443", Buffer.from("SSH-2.0-x\r\n")), "200");
  for (const bad of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "::1"])
    assert.equal(
      await ask("registry.npmjs.org:443", hello, { lookup: async () => ["104.16.0.1", bad] }),
      "403",
      bad,
    );
  assert.equal(await ask("registry.npmjs.org:443", hello, { lookup: async () => [] }), "403");
  assert.equal(reached, 1, "nothing else ever reached an address");
  store.close();
  rmSync(dir, { recursive: true, force: true });
}

async function sourceTests() {
  const never = new AbortController().signal;
  const asked: string[] = [];
  const answer =
    (...answers: Response[]) =>
    async (url: unknown) => {
      asked.push(String(url));
      return answers.shift()!;
    };
  const get = (f: unknown) => f as typeof fetch;
  const ok = await fetchSource(
    "https://github.com/a/b",
    null,
    never,
    get(answer(new Response("abc"))),
  );
  assert.ok(ok.ok && ok.archive.toString() === "abc");
  const to = (location: string) => new Response(null, { status: 302, headers: { location } });
  for (const away of ["https://evil.example/x", "http://github.com/x", "https://127.0.0.1/x"])
    assert.deepEqual(
      await fetchSource("https://github.com/a/b", "main", never, get(answer(to(away)))),
      { ok: false, reason: "repository" },
      away,
    );
  assert.deepEqual(
    await fetchSource(
      "https://github.com/a/b",
      null,
      never,
      get(answer(new Response("abcdef"))),
      5,
    ),
    { ok: false, reason: "repository-size" },
  );
  asked.length = 0;
  assert.equal((await fetchSource("https://10.0.0.1/a/b", null, never, get(answer()))).ok, false);
  assert.equal(
    (await fetchSource("https://github.com/a/b", "../x", never, get(answer()))).ok,
    false,
  );
  assert.equal(asked.length, 0, "an address that is not a repository is never asked");
}

Promise.all([doorTests(), sourceTests()]).then(
  () => {
    console.log("guest-work: ok");
    process.exit(0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
