/**
 * Compute, the servers a person rents: the "Connect a server you rent" door
 * takes a read-only key, a refused key says why and keeps the form, a
 * connected account can be removed from the list, and a dead key can be
 * replaced. Loki Cloud's card says its self-check and what its update waits
 * for.
 *
 *   npx tsx scripts/test/compute-hetzner-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computePageNow } from "../../src/lib/compute/page-now";
import { workNow } from "../../src/lib/status/work-now";
import { hetznerView } from "../../src/lib/machines/own-servers";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const KEY = "k".repeat(40);
const at = "2026-12-23T08:00:00.000Z";

const loki = {
  id: "cloud",
  about: {
    key: "cloud",
    look: "cloud",
    kind: null,
    chosen: null,
    note: null,
    firstSeen: null,
    isNew: false,
    groups: [],
    missing: null,
    battery: null,
    desktop: null,
    canName: false,
    canRemove: false,
  },
  name: "Loki Cloud",
  kind: "Server · Falkenstein, Germany",
  online: true,
  takesWork: true,
  stateLine: "On",
  lastSeen: at,
  version: "1.0.0",
  size: null,
  tools: [],
  sessions: [],
  sessionRows: [],
  care: [],
  disk: "70 GB free of 150 GB",
  memory: "6 GB free of 16 GB",
  swap: null,
  diskUsed: 0.5,
  memoryUsed: 0.6,
  toolsLine: null,
  healCheck: { at, ok: true, seconds: 24, problem: null },
};
type Servers =
  | { connected: false }
  | { connected: true; ok: true; list: unknown[] }
  | { connected: true; ok: false; error: string };
const rented = hetznerView(
  {
    id: 7,
    name: "shop-1",
    place: "Nuremberg, Germany",
    cores: 2,
    memoryGb: 4,
    diskGb: 40,
    state: "running",
    monthlyEur: 4.5,
    ipv4: null,
  },
  [],
  { usedByLoki: false, machineKey: null },
);
const machines = {
  role: "client",
  loki,
  computer: null,
  servers: { connected: false } as Servers,
  toolsOn: [],
  building: "",
  known: [],
  placement: [],
  nextStep: null,
  capacity: null,
  ciJobs: [],
  ciError: null,
  now: computePageNow({ work: workNow(null), ciJobs: [], ciRead: true, capacity: null }),
  restartWaiting: ["Checkout redesign"] as string[] | null,
  productLimits: [],
  readAt: at,
};

async function main() {
  const stage = await openStage({
    label: "compute-hetzner",
    entry: `import{MachinesView}from'./src/components/machines/MachinesView';
      import{MachineProfilePage}from'./src/components/compute/machine/MachineProfilePage';
      window.stage={list:()=><MachinesView key={Math.random()}/>,
        cloud:()=><MachineProfilePage key={Math.random()} machineKey="cloud"/>};`,
    routes: { "/api/machines": machines, "/api/crons": { jobs: [] } },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1440-dark", width: 1440, height: 900, theme: "dark" },
    ] as const) {
      machines.servers = { connected: false };
      machines.restartWaiting = ["Checkout redesign"];
      loki.healCheck = { at, ok: true, seconds: 24, problem: null };
      const page = await stage.page(view);
      const sent: string[] = [];
      await page.route("**/api/machines/hetzner", (route) => {
        const req = route.request();
        sent.push(`${req.method()} ${req.postData() ?? ""}`.trim());
        if (req.method() === "DELETE") machines.servers = { connected: false };
        else if ((req.postDataJSON() as { key: string }).key !== KEY)
          return route.fulfill({
            status: 400,
            json: { error: "Hetzner did not accept that key." },
          });
        else machines.servers = { connected: true, ok: true, list: [rented] };
        return route.fulfill({ json: { servers: 1 } });
      });
      const shot = async (name: string) => {
        if (!WALK_DIR) return;
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `${name}-${view.name}.png`) });
      };
      const fits = async (what: string) =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
          `${view.name}: ${what} does not scroll sideways`,
        );

      await stage.mount(page, "list");
      await page.getByRole("region", { name: "Loki Cloud" }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Disconnect Hetzner" }).count(), 0);
      await fits("the list");
      await shot("compute-card");

      await page.getByRole("button", { name: "Add a computer" }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("Waiting for a new computer…").waitFor();
      await dialog.getByText("Connect a server you rent").waitFor();
      await dialog.getByText("Read-only key", { exact: true }).waitFor();
      await shot("compute-add");
      await dialog.getByRole("button", { name: "Connect Hetzner" }).click();
      const field = dialog.getByLabel(/Paste the key here/);
      const save = dialog.getByRole("button", { name: "Connect", exact: true });
      assert.equal(await field.getAttribute("type"), "password");
      assert.equal(await save.isDisabled(), true, "nothing to send yet");
      await field.fill("x".repeat(30));
      await save.click();
      await dialog.getByText("Hetzner did not accept that key.").waitFor();
      assert.deepEqual(await smallTapTargets(page, "[role=dialog] form button"), []);
      await fits("the key form");
      await shot("compute-key");
      await field.fill(` ${KEY} `);
      await save.click();
      await dialog.waitFor({ state: "detached" });

      // Its servers are in the list at once, and the account can be removed.
      await page.getByRole("region", { name: "shop-1" }).waitFor();
      await page.getByText("Hetzner is connected.").waitFor();
      await fits("the connected list");
      await shot("compute-connected");
      await page.getByRole("button", { name: "Disconnect Hetzner" }).click();
      await page.getByRole("region", { name: "shop-1" }).waitFor({ state: "detached" });
      assert.deepEqual(sent, [
        `POST ${JSON.stringify({ key: "x".repeat(30) })}`,
        `POST ${JSON.stringify({ key: KEY })}`,
        "DELETE",
      ]);

      // Loki Cloud's own page: its self-check, and what its update waits for.
      await stage.mount(page, "cloud");
      await page.getByText("A stopped test session was back after 24 seconds").waitFor();
      await page.getByText(/Waiting to restart because of Checkout redesign\./).waitFor();
      assert.equal(await page.getByRole("button", { name: "Remove this machine" }).count(), 0);
      await fits("Loki Cloud's page");
      await shot("compute-cloud");

      // A failed self-check says what went wrong; no update, no line.
      machines.restartWaiting = null;
      loki.healCheck = { at, ok: false, seconds: null, problem: "it was not resumed" } as never;
      await stage.mount(page, "cloud");
      await page.getByText(/did not come back as it should: it was not resumed/).waitFor();
      assert.equal(await page.getByText(/Waiting to restart/).count(), 0);

      // A key Hetzner no longer takes: said in the list, with a way to replace it.
      machines.servers = { connected: true, ok: false, error: "Hetzner did not accept that key." };
      await stage.mount(page, "list");
      await page.getByRole("button", { name: "Paste a new key" }).click();
      await page
        .getByRole("dialog")
        .getByLabel(/Paste the key here/)
        .waitFor();
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("compute-hetzner-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
