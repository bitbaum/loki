/**
 * What a machine is and what it is called: the readers against the files of a
 * Dell Latitude 5420 (read from the real one) and of a Latitude E7470 (put
 * together from what that model has), the check the server makes of what a
 * runner sends, and the names with two computers on one account.
 *
 * Run: npx tsx scripts/test/machine-profiles.ts
 */
import assert from "node:assert/strict";
import { DEFAULT_MACHINE_NAMES, machineNameFor, ranOnName } from "@/lib/machine-name";
import { sanitizeMachineInfo } from "@/lib/machine-info";
import { aboutMachine, type AboutRow } from "@/lib/machines/about";
import { currentRows, knownMachines, mainMachine } from "@/lib/machines/identity";
import {
  cleanMachineName,
  isServerMachine,
  nameTaken,
  namesOfMachines,
} from "@/lib/machines/names";
import {
  WINDOWS_QUERY,
  friendlyName,
  linuxBatteryNow,
  linuxProfile,
  macBatteryNow,
  macProfile,
  sanitizeProfile,
  windowsProfile,
  type FactFiles,
} from "@/lib/machines/profile";
import { runsEndedByRestart } from "@/lib/orchestration/runner-restart";

/** A machine as a map of its files; remembers what was asked for. */
function machine(tree: Record<string, string>): FactFiles & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    read: (path) => {
      asked.push(path);
      return tree[path] ?? null;
    },
    list: (dir) => [
      ...new Set(
        Object.keys(tree)
          .filter((p) => p.startsWith(`${dir}/`))
          .map((p) => p.slice(dir.length + 1).split("/")[0]!),
      ),
    ],
  };
}
const cpuinfo = (model: string, cores: number, threads: number) =>
  Array.from({ length: threads }, (_, i) =>
    [
      `processor\t: ${i}`,
      `model name\t: ${model}`,
      "physical id\t: 0",
      `core id\t\t: ${i % cores}`,
    ].join("\n"),
  ).join("\n\n");
const under = (dir: string, files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [`${dir}/${name}`, `${text}\n`]));

const latitude5420 = machine({
  ...under("/sys/class/dmi/id", {
    sys_vendor: "Dell Inc.",
    product_name: "Latitude 5420",
    product_family: "Latitude",
    chassis_type: "10",
    product_serial: "SECRET1",
  }),
  "/proc/cpuinfo": cpuinfo("11th Gen Intel(R) Core(TM) i5-1145G7 @ 2.60GHz", 4, 8),
  "/proc/meminfo": "MemTotal:       15746248 kB\nMemFree: 1 kB\n",
  "/proc/sys/kernel/osrelease": "6.18.70\n",
  "/etc/os-release":
    'NAME=Tlonix\nPRETTY_NAME="Tlonix 26.11 (Zokor)"\nVERSION_ID="26.11"\nID=nixos\n',
  ...under("/sys/class/power_supply/AC", { type: "Mains", online: "1" }),
  ...under("/sys/class/power_supply/BAT0", {
    type: "Battery",
    status: "Full",
    capacity: "100",
    charge_full: "1928000",
    charge_full_design: "4145000",
    charge_now: "1928000",
    serial_number: "SECRET2",
  }),
  // A mouse on this laptop lists its battery here too.
  ...under("/sys/class/power_supply/hidpp_battery_2", {
    type: "Battery",
    scope: "Device",
    capacity: "5",
    status: "Discharging",
  }),
  ...under("/sys/block/nvme0n1", { size: "500118192", removable: "0", "queue/rotational": "0" }),
  ...under("/sys/block/loop0", { size: "900000000", removable: "0", "queue/rotational": "0" }),
  ...under("/sys/block/sda", { size: "900000000", removable: "1", "queue/rotational": "1" }),
  "/sys/class/drm/card1/device/vendor": "0x8086\n",
  "/sys/class/drm/card1-DP-2/modes": "2560x1440\n",
  "/sys/class/drm/card1-eDP-1/modes": "1920x1080\n1280x720\n",
});
const lspci = [
  '00:00.0 "Host bridge" "Intel Corporation" "11th Gen Core Processor Host Bridge" -r01 "Dell" "Device 0a20"',
  '00:02.0 "VGA compatible controller" "Intel Corporation" "TigerLake-LP GT2 [Iris Xe Graphics]" -r01 -p00 "Dell" "Device 0a20"',
].join("\n");
const p5420 = sanitizeProfile(linuxProfile(latitude5420, lspci))!;
assert.deepEqual(p5420, {
  maker: "Dell",
  model: "Latitude 5420",
  processor: "Intel Core i5-1145G7",
  cores: 4,
  form: "laptop",
  graphics: ["Intel Iris Xe Graphics"],
  system: "Tlonix 26.11",
  kernel: "6.18.70",
  memoryMb: 15377,
  diskBytes: 256060514304,
  diskKind: "nvme",
  screen: "1920 × 1080",
  battery: { health: 47 },
});
assert.equal(friendlyName(p5420), "Dell Latitude 5420");
assert.deepEqual(linuxBatteryNow(latitude5420), { percent: 100, state: "full" });
assert.ok(
  !latitude5420.asked.some((p) => /serial|uuid|address|uevent/i.test(p)),
  "no serial number or address is even asked for",
);

// The E7470: no lspci there, so the graphics card is known by its maker.
const latitudeE7470 = machine({
  ...under("/sys/class/dmi/id", {
    sys_vendor: "Dell Inc.",
    product_name: "Latitude E7470",
    product_family: "Latitude",
    chassis_type: "9",
  }),
  "/proc/cpuinfo": cpuinfo("Intel(R) Core(TM) i5-6300U CPU @ 2.40GHz", 2, 4),
  "/proc/meminfo": "MemTotal:       32768000 kB\n",
  "/etc/os-release": 'NAME=NixOS\nPRETTY_NAME="NixOS 26.05 (Yarara)"\n',
  ...under("/sys/class/power_supply/BAT0", {
    type: "Battery",
    status: "Discharging",
    capacity: "61",
    energy_full: "44000000",
    energy_full_design: "55000000",
  }),
  ...under("/sys/block/sda", { size: "500118192", removable: "0", "queue/rotational": "0" }),
  "/sys/class/drm/card0/device/vendor": "0x8086\n",
});
const pE7470 = sanitizeProfile(linuxProfile(latitudeE7470, null))!;
assert.equal(friendlyName(pE7470), "Dell Latitude E7470");
assert.equal(pE7470.processor, "Intel Core i5-6300U");
assert.equal(pE7470.cores, 2);
assert.equal(pE7470.system, "NixOS 26.05");
assert.deepEqual(pE7470.graphics, ["Intel graphics"]);
assert.equal(pE7470.diskKind, "ssd");
assert.deepEqual(pE7470.battery, { health: 80 });
assert.equal(pE7470.screen, undefined, "what cannot be read is left out");
assert.deepEqual(linuxBatteryNow(latitudeE7470), { percent: 61, state: "in-use" });

// A rented server says it is virtual, and is not called by its board's name.
const rented = sanitizeProfile(
  linuxProfile(
    machine({
      ...under("/sys/class/dmi/id", {
        sys_vendor: "Hetzner",
        product_name: "vServer",
        chassis_type: "1",
      }),
      ...under("/sys/block/sda", { size: "600000000", removable: "0", "queue/rotational": "1" }),
    }),
    '00:01.0 "VGA compatible controller" "Red Hat, Inc." "Virtio 1.0 GPU" -r01 "" ""',
  ),
)!;
assert.equal(rented.form, "virtual");
assert.equal(friendlyName(rented), "Hetzner server");
assert.equal(rented.diskKind, undefined);
assert.equal(rented.graphics, undefined);
// Nothing readable at all is no profile, not an empty one.
assert.equal(sanitizeProfile(linuxProfile(machine({}), null)), undefined);

// macOS and Windows, from what their own programs print.
const mac = sanitizeProfile(
  macProfile({
    sysctl: "Apple M2 Pro\n10\n17179869184\n",
    version: "15.2\n",
    kernel: "24.2.0",
    profiler: JSON.stringify({
      SPHardwareDataType: [{ machine_name: "MacBook Pro", machine_model: "Mac14,9" }],
      SPDisplaysDataType: [
        {
          sppci_model: "Apple M2 Pro",
          spdisplays_ndrvs: [
            {
              _spdisplays_pixels: "3024 x 1964",
              spdisplays_connection_type: "spdisplays_internal",
            },
          ],
        },
      ],
      SPPowerDataType: [
        { sppower_battery_health_info: { sppower_battery_health_maximum_capacity: "91%" } },
      ],
    }),
  }),
)!;
assert.equal(friendlyName(mac), "MacBook Pro");
assert.equal(mac.system, "macOS 15.2");
assert.equal(mac.screen, "3024 × 1964");
assert.deepEqual(mac.battery, { health: 91 });
assert.deepEqual(
  macBatteryNow(
    "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t84%; discharging; 5:12",
  ),
  { percent: 84, state: "in-use" },
);
assert.equal(macBatteryNow("Now drawing from 'AC Power'"), undefined);
const win = sanitizeProfile(
  windowsProfile(
    JSON.stringify({
      maker: "LENOVO",
      model: "20XW004AMZ",
      memory: 17179869184,
      processor: "AMD Ryzen 7 PRO 5850U with Radeon Graphics",
      cores: 8,
      system: "Microsoft Windows 11 Pro",
      chassis: 10,
      graphics: "AMD Radeon(TM) Graphics",
      disks: 512110190592,
      batteries: 1,
    }),
    "10.0.26100",
  ),
)!;
assert.equal(win.form, "laptop");
assert.equal(win.system, "Windows 11 Pro");
assert.deepEqual(win.graphics, ["AMD Radeon Graphics"]);
assert.equal(win.diskBytes, 512110190592);
assert.doesNotMatch(WINDOWS_QUERY, /serial|uuid|macaddress|username/i);
assert.equal(sanitizeProfile(windowsProfile("not json", "x y")), undefined);

// What a runner sends is not trusted: unknown fields and private ones go.
const dirty = sanitizeMachineInfo({
  hostname: "x",
  cpus: 4,
  memTotalMb: 1,
  memAvailableMb: 1,
  profile: {
    maker: "To Be Filled By O.E.M.",
    model: "<b>Thing</b> 9",
    serial: "SECRET",
    processor: "at 192.168.1.20",
    graphics: ["aa:bb:cc:dd:ee:ff", "Good card", 7],
    system: "0b7e6f0a-1111-4222-8333-444455556666",
    cores: -1,
    form: "toaster",
  },
  battery: { percent: 400, state: "full" },
})!;
assert.deepEqual(dirty.profile, { model: "bThing/b 9", graphics: ["Good card"] });
assert.equal(dirty.battery, undefined);

// ── Names, with two computers ───────────────────────────────────────────────
const now = Date.parse("2026-12-24T12:00:00Z");
const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
const row = (over: Partial<AboutRow> & { machineId: string }): AboutRow => ({
  channel: "local",
  name: "host",
  displayName: null,
  note: null,
  profile: null,
  info: null,
  runnerVersion: "0.8.96",
  firstSeenAt: at(90 * 86_400),
  lastSeenAt: at(10),
  ...over,
});
const e7470 = row({
  machineId: "aaaaaaaa-1",
  name: "g-latitudee7470",
  profile: pE7470,
  lastSeenAt: at(60),
});
const l5420 = row({
  machineId: "bbbbbbbb-2",
  name: "g-latitude5420",
  profile: p5420,
  firstSeenAt: at(600),
});
{
  const names = namesOfMachines([e7470, l5420]);
  assert.equal(names.byId["aaaaaaaa-1"], "Dell Latitude E7470");
  assert.equal(names.byId["bbbbbbbb-2"], "Dell Latitude 5420");
  assert.equal(names.local, "Dell Latitude 5420", "local is the one that spoke last");
  assert.equal(names.cloud, "Loki Cloud");
  assert.equal(machineNameFor(names, "aaaaaaaa-1"), "Dell Latitude E7470");

  // What the other one did keeps the other one's name.
  const ran = { channel: "local", hostname: "g-latitudee7470" };
  assert.equal(ranOnName(names, ran), "Dell Latitude E7470");
  assert.equal(ranOnName(names, { ...ran, computer: "bbbbbbbb-2" }), "Dell Latitude 5420");
  assert.equal(ranOnName(names, { channel: "local", hostname: null }), null, "not guessed");
  assert.equal(ranOnName(DEFAULT_MACHINE_NAMES, ran), "g-latitudee7470");
}
{
  // A chosen name wins, everywhere at once, and a heartbeat's host name does not.
  const names = namesOfMachines([{ ...e7470, displayName: "Kitchen" }, l5420]);
  assert.equal(names.byId["aaaaaaaa-1"], "Kitchen");
  assert.equal(ranOnName(names, { channel: "local", hostname: "G-LatitudeE7470" }), "Kitchen");
}
{
  // Two of one model say which is which, and keep their names in any order.
  const twin = { ...l5420, machineId: "cccccccc-3", name: "spare", firstSeenAt: at(60) };
  const byId = namesOfMachines([twin, l5420]).byId;
  assert.deepEqual(byId, namesOfMachines([l5420, twin]).byId);
  assert.equal(byId["bbbbbbbb-2"], "Dell Latitude 5420 (g-latitude5420)");
  assert.equal(byId["cccccccc-3"], "Dell Latitude 5420 (spare)");
  // Of one host name too: numbered in the order they were first seen, and what
  // ran on that host name is not given to either of them.
  const same = namesOfMachines([l5420, { ...twin, name: l5420.name }]);
  assert.equal(new Set(Object.values(same.byId)).size, 2);
  assert.equal(same.byHost["g-latitude5420"], undefined);
  // One named like the other's model: the unnamed one gives way.
  const clash = namesOfMachines([{ ...e7470, displayName: "Dell Latitude 5420" }, l5420]).byId;
  assert.equal(clash["bbbbbbbb-2"], "Dell Latitude 5420 (g-latitude5420)");
}
assert.equal(
  nameTaken([{ ...e7470, displayName: "Kitchen" }, l5420], "bbbbbbbb-2", "kitchen"),
  true,
);
assert.equal(nameTaken([{ ...e7470, displayName: "Kitchen" }], "aaaaaaaa-1", "Kitchen"), false);
assert.equal(cleanMachineName("  Küche \n  oben "), "Küche oben");
assert.equal(cleanMachineName("\u0000"), null);

// A server reports on "local" too, and never gives that word its name.
const server = row({
  machineId: "dddddddd-4",
  name: "shop-1",
  info: { capacity: { kind: "server" } } as AboutRow["info"],
  lastSeenAt: at(1),
});
assert.equal(namesOfMachines([server, e7470]).local, "Dell Latitude E7470");
// Loki Cloud is called what its owner calls it.
const cloud = row({ machineId: "eeeeeeee-5", channel: "cloud", name: "box", profile: rented });
assert.equal(namesOfMachines([cloud]).cloud, "Loki Cloud");
assert.equal(namesOfMachines([{ ...cloud, displayName: "The big one" }]).cloud, "The big one");

// The E7470 still on an older Loki Desktop that sends no id, switched off: the
// new laptop does not hide it. Once it sends its own id, the old row goes.
const oldE7470 = row({ machineId: "legacy:local", name: "g-latitudee7470", lastSeenAt: at(9000) });
assert.deepEqual(
  knownMachines([oldE7470, l5420], now).map((m) => [m.name, m.online]),
  [
    ["Dell Latitude 5420", true],
    ["g-latitudee7470", false],
  ],
);
assert.equal(currentRows([oldE7470, l5420, e7470], now).length, 2);
// Whose full report it is: by the id in it, whatever the two are called.
const both = knownMachines([e7470, l5420], now);
assert.equal(mainMachine(both, { hostname: "renamed", id: "aaaaaaaa-1" })?.id, "aaaaaaaa-1");
assert.equal(mainMachine(both, { hostname: "g-latitude5420" })?.id, "bbbbbbbb-2");

// Starting the second computer ends no work on the first.
const run = {
  id: "r1",
  channel: "local",
  firstSessionEventAtMs: now - 60_000,
  lastSessionEventAtMs: now - 30_000,
  hasOutstandingCommand: false,
  computer: "aaaaaaaa-1",
};
const boot = { bootedAtMs: now, channel: "local" };
assert.deepEqual(runsEndedByRestart([run], { ...boot, computer: "bbbbbbbb-2" }), []);
assert.deepEqual(runsEndedByRestart([run], { ...boot, computer: "aaaaaaaa-1" }), ["r1"]);
assert.deepEqual(runsEndedByRestart([{ ...run, computer: null }], boot), ["r1"]);

// ── The profile a page shows ────────────────────────────────────────────────
{
  const about = aboutMachine({ ...l5420, runnerVersion: "0.8.1", note: "Desk" }, now, true);
  const shown = Object.fromEntries(
    about.groups.flatMap((g) => g.facts).map((f) => [f.label, f.value]),
  );
  assert.equal(about.look, "laptop");
  assert.equal(about.kind, "Laptop");
  assert.equal(about.isNew, true, "first seen ten minutes ago, not named");
  assert.equal(about.desktop?.behind, true);
  assert.equal(shown.Processor, "Intel Core i5-1145G7 · 4 cores");
  assert.equal(shown.Disk, "256 GB NVMe SSD");
  assert.equal(shown.Battery, "Holds 47% of what it held when new");
  assert.equal(aboutMachine({ ...l5420, displayName: "Desk" }, now, true).isNew, false);
  // An older Loki Desktop sends no profile: said once, nothing invented.
  const older = aboutMachine(oldE7470, now, true);
  assert.equal(older.kind, null);
  assert.match(older.missing!, /Update Loki Desktop/);
  // Loki Cloud's readings are its owner's: another account is told none.
  const guest = aboutMachine(cloud, now, false);
  assert.deepEqual([guest.groups, guest.battery, guest.canRemove], [[], null, false]);
  // Tlonix pending update + headless agent (no Loki Desktop installed) + security posture.
  const infoWithUpdate = sanitizeMachineInfo({
    hostname: "tlonix-5420",
    platform: "linux",
    cpus: 8,
    load1: 0.4,
    memTotalMb: 16000,
    memAvailableMb: 9000,
    gpus: [],
    profile: p5420,
    osUpdate: { ready: true, builtAt: "2026-12-29T10:00:00Z", changeCount: 12 },
    security: {
      readAt: now,
      diskEncrypted: true,
      firewall: "on",
      agentSafety: "protected",
      sshPasswordAuth: "off",
    },
  });
  assert.deepEqual(infoWithUpdate?.osUpdate, {
    ready: true,
    builtAt: "2026-12-29T10:00:00Z",
    changeCount: 12,
  });
  assert.deepEqual(infoWithUpdate?.security, {
    readAt: now,
    diskEncrypted: true,
    firewall: "on",
    agentSafety: "protected",
    sshPasswordAuth: "off",
  });
  const badUpdate = sanitizeMachineInfo({
    hostname: "tlonix-5420",
    platform: "linux",
    cpus: 8,
    load1: 0.4,
    memTotalMb: 16000,
    memAvailableMb: 9000,
    gpus: [],
    osUpdate: { ready: false },
    security: { readAt: now, firewall: "bogus" },
  });
  assert.equal(badUpdate?.osUpdate, undefined);
  assert.equal(badUpdate?.security, undefined);
  const tlonixAgent = aboutMachine(
    { ...l5420, runnerVersion: "box-0.8.107", info: infoWithUpdate },
    now,
    true,
  );
  assert.equal(tlonixAgent.desktop, null, "headless agent is not Loki Desktop");
  assert.equal(tlonixAgent.osName, "Tlonix 26.11");
  assert.deepEqual(tlonixAgent.osUpdate, {
    ready: true,
    builtAt: "2026-12-29T10:00:00Z",
    changeCount: 12,
  });
  assert.equal(tlonixAgent.security?.warnCount, 1, "only the pending Tlonix OS update warns");
  assert.equal(tlonixAgent.security?.goodCount, 4, "disk, firewall, agent safety, ssh all good");
}

/** A laptop that joined with a code reports like a server and is a laptop. */
{
  const joined = { info: { capacity: { kind: "server" } } as AboutRow["info"] };
  assert.equal(isServerMachine({ ...joined, profile: { form: "laptop" } }), false);
  assert.equal(isServerMachine({ ...joined, profile: { form: "virtual" } }), true);
  assert.equal(isServerMachine({ ...joined, profile: null }), true, "an older agent does not say");
  assert.equal(isServerMachine({ info: null, profile: null }), false);
  // Loki Desktop inside a virtual machine: somebody sits at it.
  assert.equal(isServerMachine({ info: null, profile: { form: "virtual" } }), false);
}

console.log("machine-profiles: ok");
