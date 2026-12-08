/**
 * Drag both Terminal dividers on a running Loki and read the columns back:
 * they move, the session keeps its room, and a reload keeps the widths.
 *
 * Run: WALK_BASE=http://localhost:3123 WALK_OWNER_EMAIL=… npx tsx scripts/walk/terminal-dividers.ts <outdir>
 * (the owner signed up by app-first-time-walk.ts, with its password)
 */
import { chromium, type Page } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.WALK_BASE ?? "http://localhost:3123";
const OWNER = process.env.WALK_OWNER_EMAIL ?? "";
const PASSWORD = "walk-first-time-Pw1!";
const out = process.argv[2] ?? "walk-dividers";

async function columns(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector(".ui-term-shell");
    return el ? getComputedStyle(el).gridTemplateColumns.split(" ").map(parseFloat) : [];
  });
}

async function dragBy(page: Page, label: string, dx: number) {
  const box = await page.getByRole("separator", { name: `Resize: ${label}` }).boundingBox();
  if (!box) throw new Error(`no divider: ${label}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 5 });
  await page.mouse.move(x + dx, y, { steps: 5 });
  await page.mouse.up();
}

async function main() {
  if (!OWNER) throw new Error("WALK_OWNER_EMAIL is required");
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${BASE}/sign-in`, { timeout: 120_000 });
  await page.getByLabel("Email").fill(OWNER);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 60_000 });
  await page.goto(`${BASE}/terminal`, { timeout: 120_000 });
  await page.evaluate(() => {
    localStorage.removeItem("loki.terminal.width.sessions");
    localStorage.removeItem("loki.terminal.width.pane");
    localStorage.setItem("loki.terminal.monitor.open", "1");
  });
  await page.reload();
  await page.getByRole("separator", { name: "Resize: Sessions" }).waitFor({ timeout: 60_000 });
  // The pane was left open; it appears once presence says where the browser runs.
  await page.getByRole("separator", { name: "Resize: Side pane" }).waitFor({ timeout: 60_000 });
  const before = await columns(page);
  await page.screenshot({ path: path.join(out, "1-before.png") });

  await dragBy(page, "Sessions", 80);
  await dragBy(page, "Side pane", -100);
  const after = await columns(page);
  await page.screenshot({ path: path.join(out, "2-dragged.png") });

  await dragBy(page, "Side pane", -2000);
  const squeezed = await columns(page);
  await page.screenshot({ path: path.join(out, "3-pane-as-wide-as-it-goes.png") });

  await page.reload();
  await page.getByRole("separator", { name: "Resize: Side pane" }).waitFor({ timeout: 60_000 });
  const reloaded = await columns(page);

  await page.getByRole("separator", { name: "Resize: Side pane" }).dblclick();
  const reset = await columns(page);
  await page.screenshot({ path: path.join(out, "4-reset.png") });
  await browser.close();

  const report = { before, after, squeezed, reloaded, reset };
  console.log(JSON.stringify(report));
  const ok =
    after[0] === before[0] + 80 &&
    after[2] === before[2] + 100 &&
    squeezed[1] >= 352 &&
    reloaded[0] === squeezed[0] &&
    reloaded[2] === squeezed[2] &&
    reset[2] === 420;
  console.log(ok ? "✓ dividers drag, keep the session's room, survive a reload, reset" : "✗");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
