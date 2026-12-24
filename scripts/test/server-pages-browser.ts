/**
 * Rented servers in a real browser: their cards on Compute, a page for one
 * that Hetzner lists and for one typed in, adding one, changing one and
 * removing one. Fits a phone, and every control is one a finger can hit.
 *
 *   WALK_DIR=/tmp/shots npx tsx scripts/test/server-pages-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computePageNow } from "../../src/lib/compute/page-now";
import { workNow } from "../../src/lib/status/work-now";
import {
  hetznerView,
  readServerForm,
  typedServers,
  type ServerForm,
} from "../../src/lib/machines/own-servers";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const at = new Date(Date.now() - 60_000).toISOString();
const forge = hetznerView(
  {
    id: 176,
    name: "gitea",
    place: "Nuremberg, Germany",
    cores: 2,
    memoryGb: 4,
    diskGb: 40,
    state: "running",
    monthlyEur: 5.93,
    ipv4: null,
  },
  [
    {
      provider: "hetzner",
      serverId: "176",
      name: "Standby forge",
      note: "Takes over when GitHub is away.",
      company: null,
      place: null,
      cores: null,
      memoryGb: null,
      diskGb: null,
      graphics: null,
      priceCents: null,
      currency: null,
    },
  ],
  { usedByLoki: false, machineKey: null },
);
const typed = (form: ServerForm) => {
  const read = readServerForm(form);
  assert.ok(read.ok);
  return typedServers([{ provider: "own", serverId: "x1", ...read.fields }]);
};
const FORM: ServerForm = {
  name: "Picture maker",
  note: "",
  company: "Oracle",
  place: "Zurich",
  cores: "8",
  memoryGb: "64",
  diskGb: "500",
  graphics: "NVIDIA RTX 4000",
  price: "184",
  currency: "CHF",
};
const machines = {
  role: "client",
  loki: null,
  computer: null,
  servers: { connected: true, ok: true, list: [forge] },
  typedServers: typed(FORM),
  toolsOn: [],
  building: "",
  known: [],
  others: [],
  placement: [],
  nextStep: null,
  capacity: null,
  ciJobs: [],
  ciError: null,
  now: computePageNow({ work: workNow(null), ciJobs: [], ciRead: true, capacity: null }),
  restartWaiting: null,
  productLimits: [],
  readAt: at,
};

async function main() {
  const stage = await openStage({
    label: "server-pages",
    entry: `import{MachinesView}from'./src/components/machines/MachinesView';
      import{MachineProfilePage}from'./src/components/compute/machine/MachineProfilePage';
      window.stage={list:()=><MachinesView key={Math.random()}/>,
        one:(p)=><MachineProfilePage key={Math.random()} {...p}/>};`,
    routes: { "/api/machines": machines },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 900, theme: "dark" },
      { name: "1280-light", width: 1280, height: 900, theme: "light" },
    ] as const) {
      machines.typedServers = typed(FORM);
      const page = await stage.page(view);
      const sent: { method: string; url: string; body: unknown }[] = [];
      let refuse: string | null = null;
      await page.route("**/api/machines/servers**", (route) => {
        const req = route.request();
        const body = req.postDataJSON() as ServerForm | null;
        sent.push({ method: req.method(), url: new URL(req.url()).pathname, body });
        if (refuse) return route.fulfill({ status: 409, json: { error: refuse } });
        if (req.method() === "DELETE") machines.typedServers = [];
        else if (body && "cores" in body) machines.typedServers = typed(body);
        return route.fulfill({ json: { ok: true } });
      });
      const check = async (name: string, within = "") => {
        await page.waitForTimeout(200);
        if (WALK_DIR) {
          fs.mkdirSync(WALK_DIR, { recursive: true });
          await page.screenshot({
            path: path.join(WALK_DIR, `server-${name}-${view.name}.png`),
            fullPage: !within,
          });
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
          `${view.name}: ${name} does not scroll sideways`,
        );
        if (view.width === 390)
          assert.deepEqual(
            await smallTapTargets(
              page,
              ["button.ui-btn-primary", "button.ui-btn-secondary", "form input", "form select"]
                .map((s) => `${within} ${s}`)
                .join(", "),
            ),
            [],
            `${view.name}: ${name}`,
          );
      };

      // Compute: both are cards that open a page, and the graphics card counts.
      await stage.mount(page, "list");
      const card = page.getByRole("region", { name: "Standby forge" });
      await card.getByText("€5.93 a month").waitFor();
      assert.equal(
        await card.getByRole("link").getAttribute("href"),
        "/compute/machines/hetzner%3A176",
      );
      await page
        .getByRole("region", { name: "Picture maker" })
        .getByText("Loki cannot see if it is on")
        .waitFor();
      await page.getByText("In Picture maker").waitFor();
      await check("list");

      // Add one: what is wrong is said, and nothing typed is lost.
      await page.getByRole("button", { name: "Add a computer" }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Add a server somewhere else" }).click();
      await dialog.getByRole("button", { name: "Add server" }).click();
      await dialog.getByText("Give the server a name.").waitFor();
      assert.equal(sent.length, 0);
      await dialog.getByLabel("Name", { exact: true }).fill("Backup box");
      await dialog.getByLabel("Cores").fill("4");
      await dialog.getByLabel("Price a month").fill("9,90");
      await check("add", "[role=dialog]");
      refuse = "Another of your machines is already called Backup box.";
      await dialog.getByRole("button", { name: "Add server" }).click();
      await dialog.getByText(refuse).waitFor();
      refuse = null;
      await dialog.getByRole("button", { name: "Add server" }).click();
      await dialog.waitFor({ state: "detached" });
      await page.getByRole("region", { name: "Backup box" }).waitFor();
      machines.typedServers = typed(FORM);

      // Hetzner's: its own name is still told, and only name and note change.
      await stage.mount(page, "one", { machineKey: "hetzner:176" });
      await page.getByText("Watch only").waitFor();
      await page.getByText("gitea", { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Remove this server" }).count(), 0);
      await check("hetzner");
      await page.getByRole("button", { name: "Rename" }).click();
      await page.getByLabel(/^Name/).fill("Forge");
      await check("rename");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByRole("button", { name: "Rename" }).waitFor();
      assert.deepEqual(sent.at(-1), {
        method: "PATCH",
        url: "/api/machines/servers/hetzner%3A176",
        body: { name: "Forge", note: "Takes over when GitHub is away." },
      });

      // One typed in: changed in full, and removed only after a second yes.
      await stage.mount(page, "one", { machineKey: "own:x1" });
      await page.getByText("Written down by you").waitFor();
      await check("typed");
      await page.getByRole("button", { name: "Edit" }).click();
      await page.getByLabel("Cores").fill("16");
      await check("edit");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("16 cores", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Remove this server" }).click();
      await page.getByText(/The server itself is not touched/).waitFor();
      assert.equal(sent.filter((s) => s.method === "DELETE").length, 0);
      await check("remove");
      await page.getByRole("button", { name: "Yes, remove it" }).click();
      await page.waitForTimeout(200);
      assert.equal(sent.at(-1)?.method, "DELETE");

      await stage.mount(page, "one", { machineKey: "own:x1" });
      await page.getByText("This machine is not on your account").waitFor();
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("server-pages-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
