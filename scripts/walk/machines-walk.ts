/**
 * Walk Machines as a new client (Agata) and as the owner, at 390 and 1280:
 * what each sees, the Hetzner steps opened, a wrong key, Grok switched on.
 *
 * Run: WALK_BASE=http://localhost:3123 WALK_OWNER_EMAIL=… npx tsx scripts/walk/machines-walk.ts <outdir>
 */
import { chromium, type Page } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.WALK_BASE ?? "http://localhost:3123";
const OWNER = process.env.WALK_OWNER_EMAIL ?? "";
const PASSWORD = "walk-first-time-Pw1!";
const out = process.argv[2] ?? "walk-machines";

async function signUp(page: Page, tag: string) {
  await page.goto(`${BASE}/sign-up`, { timeout: 120_000 });
  const reveal = page.getByText("Create one", { exact: true });
  if (await reveal.isVisible().catch(() => false)) await reveal.click();
  const name = page.getByLabel(/name/i).first();
  if (await name.isVisible().catch(() => false)) await name.fill("Agata");
  await page.getByLabel(/email/i).first().fill(`agata-${tag}-${Date.now()}@example.com`);
  const pw = page.locator('input[type="password"]');
  for (let i = 0; i < (await pw.count()); i++) await pw.nth(i).fill(PASSWORD);
  await page
    .getByRole("button", { name: /create|sign up|continue/i })
    .last()
    .click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-up"), { timeout: 60_000 });
}

async function signIn(page: Page, email: string) {
  await page.goto(`${BASE}/sign-in`, { timeout: 120_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 60_000 });
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const failures: string[] = [];
  for (const vp of [
    { w: 390, h: 844, tag: "390" },
    { w: 1280, h: 800, tag: "1280" },
  ]) {
    const shot = async (page: Page, name: string) =>
      page.screenshot({ path: path.join(out, `${vp.tag}-${name}.png`), fullPage: true });
    const ctx = await browser.newContext({
      viewport: { width: vp.w, height: vp.h },
      deviceScaleFactor: vp.w === 390 ? 2 : 1,
    });
    const page = await ctx.newPage();
    try {
      await signUp(page, vp.tag);
      await page.goto(`${BASE}/machines`);
      await page.getByRole("heading", { name: "Your servers" }).waitFor({ timeout: 60_000 });
      await shot(page, "agata-machines");
      await page.getByRole("button", { name: "Connect Hetzner" }).click();
      await shot(page, "agata-hetzner-steps");
      await page.getByLabel("Paste the key here").fill("not-a-real-key-".repeat(4));
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByText(/did not (accept|answer)/).waitFor({ timeout: 30_000 });
      await shot(page, "agata-wrong-key");
    } catch (e) {
      failures.push(`${vp.tag} agata: ${(e as Error).message.split("\n")[0]}`);
      await shot(page, "agata-failed");
    }
    await ctx.close();

    if (OWNER && vp.w === 1280) {
      const octx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const op = await octx.newPage();
      try {
        await signIn(op, OWNER);
        await op.goto(`${BASE}/machines`);
        await op.getByRole("heading", { name: "Loki's computers" }).waitFor({ timeout: 60_000 });
        await op.waitForTimeout(3000);
        await shot(op, "owner-machines");
        const on = op.getByRole("button", { name: "Turn on Grok" }).first();
        if (await on.count()) {
          await on.click();
          await op
            .getByRole("button", { name: "Turn off Grok" })
            .first()
            .waitFor({ timeout: 30_000 });
          await shot(op, "owner-grok-on");
          await op.getByRole("button", { name: "Turn off Grok" }).first().click();
          await op
            .getByRole("button", { name: "Turn on Grok" })
            .first()
            .waitFor({ timeout: 30_000 });
        } else failures.push("owner: no Turn on Grok button");
      } catch (e) {
        failures.push(`owner: ${(e as Error).message.split("\n")[0]}`);
        await shot(op, "owner-failed");
      }
      await octx.close();
    }
  }
  await browser.close();
  console.log(failures.length ? failures.map((f) => `✗ ${f}`).join("\n") : "✓ machines walk");
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
