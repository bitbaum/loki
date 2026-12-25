/**
 * Adding, updating and completing one's machines, as a person meets it: the
 * one question in the browser, the one button inside Loki Desktop, the update
 * pressed on a phone, and "Is that everything?" until it is answered.
 *
 *   npx tsx scripts/test/easy-machines-browser.ts   (WALK_DIR=… for pictures)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const ask = {
  port: 40123,
  state: "a".repeat(32),
  challenge: "b".repeat(64),
  name: "Dell Latitude 5420",
};
const card = (name: string, version: string) => ({
  id: "local",
  computer: `m-${name}`,
  name,
  online: true,
  tools: [{ label: "Claude Code", tone: "positive", on: true }],
  about: {
    key: name,
    isNew: false,
    groups: [],
    desktop: { version, latest: "0.9.5", behind: version !== "0.9.5" },
  },
});
const view = {
  computer: card("Dell Latitude 5420", "0.8.99"),
  others: [card("Dell Latitude E7470", "0.8.92")],
  servers: { connected: false },
  typedServers: [],
};

async function main() {
  const stage = await openStage({
    label: "easy-machines",
    entry: `import{AddThisComputer}from'./src/components/compute/machine/AddThisComputer';
      import{UpdateMachine}from'./src/components/compute/machine/UpdateMachine';
      import{DesktopSignIn}from'./src/components/desktop/DesktopSignIn';
      import{IsThatEverything}from'./src/components/redesign/compute/IsThatEverything';
      import{ConnectMachineStep}from'./src/components/onboarding/ConnectMachineStep';
      import{AuthPage}from'./src/components/redesign/auth/AuthPage';
      import{AuthCard,AuthHeading}from'./src/components/auth/AuthShell';
      const v=${JSON.stringify(view)};
      const Pad=({children})=><main className="flex flex-col gap-4 p-4">{children}</main>;
      window.added=[];
      window.stage={
        ask:()=><AddThisComputer ask={${JSON.stringify(ask)}} account="ana@example.test"/>,
        askNew:()=><AddThisComputer ask={${JSON.stringify({ ...ask, hearsNo: true })}}/>,
        done:()=><AddThisComputer said="done"/>,
        window:()=><AuthPage><AuthHeading title="Sign in"/><DesktopSignIn><p>The forms</p></DesktopSignIn></AuthPage>,
        update:()=><Pad><UpdateMachine machine={v.computer}/><UpdateMachine machine={v.others[0]}/></Pad>,
        everything:()=><Pad><IsThatEverything view={v} onAdd={(w)=>window.added.push(w)}/></Pad>,
        first:()=><AuthPage><AuthHeading title="Add your computer"/><AuthCard><ConnectMachineStep saving={false} onComplete={()=>{}}/></AuthCard></AuthPage>};`,
    routes: {},
  });
  if (!stage) return;
  try {
    for (const size of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1440-dark", width: 1440, height: 900, theme: "dark" },
    ] as const) {
      const page = await stage.page(size);
      const shot = async (name: string) => {
        if (!WALK_DIR) return;
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `easy-${name}-${size.name}.png`) });
      };
      const fits = async (what: string) =>
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          `${what} fits ${size.name}`,
        );

      // First run: nothing yet, then a computer that has arrived.
      let arrived = false;
      await page.route("**/api/machines", (r) =>
        r.fulfill({ json: arrived ? view : { ...view, computer: null, others: [] } }),
      );
      await stage.mount(page, "first");
      await page.getByRole("link", { name: /^Download for/ }).waitFor();
      await fits("the first computer");
      await shot("first");
      arrived = true;
      await page.getByText("Dell Latitude 5420 is added.").waitFor({ timeout: 12_000 });
      await shot("first-added");

      // The one question. A yes goes back to this computer, and nowhere else.
      let refuse = true;
      const asked: unknown[] = [];
      await page.route("**/api/agent-tokens/desktop", (r) => {
        asked.push(r.request().postDataJSON());
        if (refuse) return r.fulfill({ status: 429, json: { error: "Too many tries." } });
        return r.fulfill({ json: { ok: true, grant: "desk_1" } });
      });
      await stage.mount(page, "ask");
      await page.getByRole("heading", { name: "Is this computer yours?" }).waitFor();
      await fits("the question");
      await shot("ask");
      await page.getByRole("button", { name: "Yes, it's mine" }).click();
      await page.getByRole("alert").getByText("Too many tries.").waitFor();
      assert.deepEqual(asked, [{ challenge: ask.challenge, name: ask.name }]);

      // Inside Loki Desktop one button is all there is; in a browser, the forms.
      await stage.mount(page, "window");
      await page.getByText("The forms").waitFor();
      // As text: a function here would carry the test runner's own helpers.
      await page.evaluate(
        `window.fleetRunner={connectInBrowser:()=>new Promise((r)=>setTimeout(()=>r({ok:false,error:"Nobody said yes."}),600))}`,
      );
      await stage.mount(page, "done");
      await page.getByText("Your new computer is ready").waitFor();
      await stage.mount(page, "window");
      await page.getByRole("button", { name: "Continue in your browser" }).waitFor();
      assert.equal(await page.getByText("The forms").count(), 0);
      await shot("window");
      await page.getByRole("button", { name: "Continue in your browser" }).click();
      await page.getByText("Your browser is open.").waitFor();
      await page.getByRole("alert").getByText("Nobody said yes.").waitFor();
      await page.getByRole("button", { name: "Sign in here instead" }).click();
      await page.getByText("The forms").waitFor();

      // Update from here: sessions first, then that computer's password.
      const sent: Array<{ computer: string; anyway: boolean }> = [];
      await page.route("**/api/machines/update", (r) => {
        sent.push(r.request().postDataJSON());
        return r.fulfill({ json: { ok: true, resultUrl: "/api/machines/update/1" } });
      });
      await page.route("**/api/machines/update/1", (r) =>
        r.fulfill({
          json: {
            ok: true,
            answer: sent.at(-1)!.anyway
              ? { state: "password", version: "0.9.5" }
              : { state: "busy", working: 1 },
          },
        }),
      );
      await stage.mount(page, "update");
      await page.getByText("This version cannot update from here yet.").waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Update" }).count(),
        1,
        "the old one is by hand",
      );
      await shot("update");
      await page.getByRole("button", { name: "Update" }).click();
      await page.getByText("1 session is working there.").waitFor();
      await page.getByRole("button", { name: "Update anyway" }).click();
      await page.getByText("Dell Latitude 5420 asks for its own password now").waitFor();
      assert.deepEqual(sent, [
        { computer: "m-Dell Latitude 5420", anyway: false },
        { computer: "m-Dell Latitude 5420", anyway: true },
      ]);
      await shot("update-password");

      // Asked until answered.
      await stage.mount(page, "everything");
      await page.getByText("Dell Latitude 5420, Dell Latitude E7470").waitFor();
      await fits("the checklist");
      assert.deepEqual(await smallTapTargets(page, "main button, main a"), []);
      await shot("everything");
      await page.getByRole("button", { name: "Add Servers" }).click();
      assert.deepEqual(
        await page.evaluate(() => (window as unknown as { added: string[] }).added),
        ["server"],
      );
      await page.getByRole("button", { name: "That's everything" }).click();
      await page.getByText("Is that everything?").waitFor({ state: "detached" });

      await stage.mount(page, "ask");
      await page.getByRole("button", { name: "No", exact: true }).click();
      await page.getByText("Nothing was added").waitFor();
      // A Loki Desktop that can hear a no is told: it must not wait for a yes.
      const refusing = await stage.page(size);
      await refusing.route(/^http:\/\/127\.0\.0\.1:40123\//, (r) => r.fulfill({ body: "back" }));
      const told = refusing.waitForRequest(/^http:\/\/127\.0\.0\.1:40123\/added\?/);
      await stage.mount(refusing, "askNew");
      await refusing.getByRole("button", { name: "No", exact: true }).click();
      assert.equal(new URL((await told).url()).searchParams.get("grant"), "no");
      await refusing.close();
      await stage.mount(page, "update"); // Another screen between: this one keeps its answer.

      // And the yes itself, last: it leaves the page for 127.0.0.1.
      refuse = false;
      await page.route(/^http:\/\/127\.0\.0\.1:40123\//, (r) => r.fulfill({ body: "back" }));
      const away = page.waitForRequest(/^http:\/\/127\.0\.0\.1:40123\/added\?/);
      await stage.mount(page, "ask");
      await page.getByRole("button", { name: "Yes, it's mine" }).click();
      const to = new URL((await away).url());
      assert.deepEqual(Object.fromEntries(to.searchParams), { state: ask.state, grant: "desk_1" });
      assert.deepEqual(
        stageErrors(page).filter((e) => !/429/.test(String(e))),
        [],
      );
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("easy-machines-browser: ok");
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
