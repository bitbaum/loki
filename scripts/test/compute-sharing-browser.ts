/**
 * Sharing a computer, in a real browser: its owner sees what the seal says,
 * what waits for a yes and what runs; the person it is shared with sends a
 * command and reads what came back. Fits a phone, and every control is one a
 * finger can hit.
 *
 *   WALK_DIR=/tmp/shots npx tsx scripts/test/compute-sharing-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { GuestJobResponse } from "../../src/app/api/machines/guest-work/jobs/[id]/route";
import type { GuestJobsResponse } from "../../src/app/api/machines/guest-work/jobs/route";
import type { GuestWorkResponse } from "../../src/app/api/machines/guest-work/route";
import type { SharesResponse } from "../../src/app/api/machines/shares/route";
import type { GuestJobView } from "../../src/lib/guest-work/views";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const job = (id: string, over: Partial<GuestJobView>): GuestJobView => ({
  id,
  command: "npm test",
  repo: "https://github.com/example/shop",
  ref: null,
  state: "done",
  reason: "exit",
  exitCode: 0,
  stopping: false,
  createdAt: ago(90),
  finishedAt: ago(85),
  ...over,
});
const jobs = [
  job("j1", {
    state: "waiting",
    reason: null,
    exitCode: null,
    createdAt: ago(2),
    finishedAt: null,
  }),
  job("j2", {
    command: "python train.py --epochs 20 --out result.json",
    state: "running",
    reason: null,
    exitCode: null,
    createdAt: ago(9),
    finishedAt: null,
  }),
  job("j3", {}),
];
const work: GuestWorkResponse = {
  on: true,
  online: true,
  seal: { ready: true, check: 1, tool: "podman", packages: true, passed: 19, at: ago(60) },
  jobs: jobs.map((j) => ({ ...j, who: "Ana" })),
};
const shares: SharesResponse = {
  mine: [
    { id: "s1", computer: "c1", who: "Ana", mode: "ask", state: "active", expiresAt: null },
    {
      id: "s2",
      computer: "c1",
      who: "ben@example.org",
      mode: "ask",
      state: "waiting",
      expiresAt: ago(-4000),
    },
  ],
  withMe: [
    {
      id: "g1",
      name: "Studio desktop",
      owner: "Mira",
      online: true,
      runs: true,
      packages: true,
      endsAt: ago(-9000),
    },
  ],
};
const sent: GuestJobsResponse = { jobs };
const one: GuestJobResponse = { job: jobs[2]!, output: "42 tests passed\nDone in 12.4 s\n" };

async function main() {
  const stage = await openStage({
    label: "compute-sharing",
    entry: `import MachineSharing from'./src/components/redesign/compute/MachineSharing';
      import{SharedWithMe}from'./src/components/redesign/compute/SharedWithMe';
      window.stage={owner:()=><div style={{padding:16}}><MachineSharing key={Math.random()} computer="c1" name="Dell Latitude 5420"/></div>,
        guest:()=><div style={{padding:16}}><SharedWithMe key={Math.random()} openShare="g1"/></div>};`,
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 900, theme: "dark" },
    ] as const) {
      const page = await stage.page(view);
      const posts: unknown[] = [];
      await page.route("**/api/machines/**", (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() !== "GET") {
          posts.push(route.request().postDataJSON());
          return route.fulfill({ json: { ok: true, job: jobs[0] } });
        }
        if (url.pathname.endsWith("/shares")) return route.fulfill({ json: shares });
        if (url.pathname.endsWith("/guest-work/jobs")) return route.fulfill({ json: sent });
        if (url.pathname.includes("/guest-work/jobs/")) return route.fulfill({ json: one });
        return route.fulfill({ json: work });
      });
      for (const who of ["owner", "guest"]) {
        await stage.mount(page, who);
        await page.getByText("npm test").first().waitFor();
        await page.waitForTimeout(300);
        if (WALK_DIR) {
          fs.mkdirSync(WALK_DIR, { recursive: true });
          await page.screenshot({
            path: path.join(WALK_DIR, `sharing-${who}-${view.name}.png`),
            fullPage: true,
          });
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
          `${view.name}: ${who} does not scroll sideways`,
        );
        if (view.width === 390)
          assert.deepEqual(
            await smallTapTargets(
              page,
              "button:not(.ui-switch, .ui-listrow-hit), a, input, textarea, select",
            ),
            [],
            `${view.name}: ${who}`,
          );
        if (who === "owner") {
          await page
            .getByRole("button", { name: /allow|yes/i })
            .first()
            .click();
          await page.waitForTimeout(100);
          assert.deepEqual(posts.at(-1), { action: "allow" });
        }
      }
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("compute-sharing-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
