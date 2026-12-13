/**
 * Walk the REAL app as a first-time user, at 390×844 (touch) and 1280×800,
 * against a running dev server and its own database: land, sign up, Home,
 * Terminal (start a session, Cloud / Your computer, sessions, tabs), chat,
 * approvals, settings, the Browser view. Every step is a screenshot plus the
 * words on screen, sideways overflow and every control under 44 px.
 *
 *   WALK_BASE=http://localhost:3123 npx tsx scripts/walk/app-first-time-walk.ts <out dir>
 *
 * The first run on an empty database creates the owner through /setup (the
 * self-hosted first-run), so later runs walk a fresh sign-up on a Loki that
 * already has an owner — what a first-time visitor to a hosted Loki meets.
 * The terminal-only fixture walk (scripts/walk/terminal-first-time-walk.ts)
 * covers states this one cannot reach without a runner (sessions open).
 *
 * Two more people, when named (both with the walk's password):
 *   WALK_CUSTOMER_EMAIL — an invited account (users.private_builder) whose
 *     cloud reads online (a fresh runtime_snapshots row): the Browser, typed
 *     address to live page to a tap on it.
 *   WALK_OWNER_EMAIL — the owner (users.is_default), for the home terminal.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { measure } from "./terminal-first-time-walk";

const BASE = process.env.WALK_BASE ?? "http://localhost:3123";
const PASSWORD = "walk-first-time-Pw1!";

type Viewport = { tag: string; width: number; height: number; touch: boolean };
const VIEWPORTS: Viewport[] = [
  { tag: "390", width: 390, height: 844, touch: true },
  { tag: "1280", width: 1280, height: 800, touch: false },
];

type Shot = (name: string, note?: string) => Promise<void>;

/** Pages hold event streams open, so "network idle" never comes: load, then a beat. */
async function settle(page: Page) {
  await page.waitForLoadState("load", { timeout: 60_000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
}

async function signIn(page: Page, email: string) {
  await page.goto(`${BASE}/sign-in`, { timeout: 120_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 60_000 });
}

async function ensureOwner(browser: Browser) {
  const page = await browser.newPage();
  await page.goto(`${BASE}/setup`, { timeout: 120_000 });
  await settle(page);
  if (!page.url().includes("/setup") || !(await page.getByPlaceholder("e.g. Alex").count())) {
    await page.close();
    return;
  }
  await page.getByPlaceholder("e.g. Alex").fill("Owner");
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill(PASSWORD);
  await pw.nth(1).fill(PASSWORD);
  await page.getByRole("button", { name: /Create account/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/setup"), { timeout: 60_000 });
  await page.close();
}

async function main() {
  const out = path.resolve(process.argv[2] ?? ".tmp/app-walk");
  const only = process.env.WALK_ONLY?.split(",");
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  await ensureOwner(browser);
  const report: string[] = [];

  for (const vp of VIEWPORTS) {
    if (only && !only.includes(vp.tag)) continue;
    let n = 0;
    /** One person's browser: its own cookies, the viewport's shape. */
    const person = async (who: string, run: (page: Page, shot: Shot) => Promise<void>) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.touch ? 2 : 1,
        hasTouch: vp.touch,
        isMobile: vp.touch,
      });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
      const shot: Shot = async (name, note = "") => {
        await settle(page);
        n += 1;
        const file = `${vp.tag}-${String(n).padStart(2, "0")}-${name}.png`;
        await page.screenshot({ path: path.join(out, file) });
        const m = await measure(page);
        report.push(
          `## ${file}\n- who: ${who}\n- url: ${page.url().replace(BASE, "")}${note ? `\n- note: ${note}` : ""}\n- overflow: ${m.overflow}\n- under 44px: ${m.small.join(", ") || "none"}\n- errors: ${errors.splice(0).join(" | ") || "none"}\n\n${m.text.slice(0, 900)}\n`,
        );
        console.log(`  ${file}`);
      };
      try {
        await run(page, shot);
      } catch (e) {
        const why = (e as Error).message.split("\n")[0];
        report.push(`## ${vp.tag} ${who}: FAILED ${why}\n`);
        console.log(`  ✗ ${who}: ${why}`);
        await shot(`${who}-failed`).catch(() => undefined);
      }
      await ctx.close();
    };

    // A. Someone who has never been here: land, sign up, look around.
    await person("first-time", async (page, shot) => {
      await page.goto(BASE, { timeout: 120_000 });
      await shot("land");
      await page.goto(`${BASE}/sign-in`);
      await shot("sign-in");
      await page.goto(`${BASE}/sign-up`);
      await shot("sign-up");
      const reveal = page.getByText("Create one", { exact: true });
      if (await reveal.isVisible().catch(() => false)) await reveal.click();
      const name = page.getByLabel(/name/i).first();
      if (await name.isVisible().catch(() => false)) await name.fill("Walker");
      await page.getByLabel(/email/i).first().fill(`walk-${vp.tag}-${Date.now()}@example.com`);
      const pw = page.locator('input[type="password"]');
      for (let i = 0; i < (await pw.count()); i++) await pw.nth(i).fill(PASSWORD);
      await shot("sign-up-filled");
      await page
        .getByRole("button", { name: /create|sign up|continue/i })
        .last()
        .click();
      await page.waitForURL((u) => !u.pathname.startsWith("/sign-up"), { timeout: 60_000 });
      await page.goto(`${BASE}/control`);
      await page.getByText("Add a project").first().waitFor({ timeout: 60_000 });
      await shot("home");
      await page.goto(`${BASE}/terminal`, { timeout: 120_000 });
      await page
        .getByText(/invited accounts|Use this computer/)
        .first()
        .waitFor({ timeout: 60_000 });
      await shot("terminal-cloud-invite-only");
      // A phone switches with the pill; a wide screen with the machine's line.
      await page
        .getByRole("button", { name: /^(Your computer|This computer)/ })
        .first()
        .click();
      await shot("terminal-your-computer");
      await page.goto(`${BASE}/loki`);
      const box = page.getByPlaceholder(/ask anything|Message|Ask/i).first();
      await box.fill("What can you do for me?");
      await shot("chat-typed");
      // A first site, from the landing box's sentence (Agata, 4 Dec 2026).
      await page.goto(
        `${BASE}/control/new-from-scratch?brief=${encodeURIComponent(
          "A site for my beauty salon in Zürich: treatments, prices, opening hours and booking.",
        )}`,
      );
      await page.waitForURL((u) => u.pathname === "/change", { timeout: 60_000 });
      await page.getByRole("button", { name: /Build my site/ }).waitFor({ timeout: 60_000 });
      await shot("new-site-brief");
      await page.getByRole("button", { name: /Build my site/ }).click();
      await page.waitForURL((u) => u.pathname.startsWith("/change/requests/"), {
        timeout: 60_000,
      });
      await shot("new-site-requested");
      await page.goto(`${BASE}/approvals`);
      await shot("approvals");
      await page.goto(`${BASE}/settings`);
      await shot("settings");
    });

    // B. An invited account with the cloud online: the Browser, end to end.
    const customer = process.env.WALK_CUSTOMER_EMAIL;
    if (customer) {
      await person("customer", async (page, shot) => {
        await signIn(page, customer);
        await page.goto(`${BASE}/terminal`, { timeout: 120_000 });
        await page.getByRole("button", { name: "Open the browser" }).waitFor({ timeout: 90_000 });
        await shot("terminal-nothing-open");
        await page.getByRole("button", { name: "Open the browser" }).click();
        await page.getByLabel("Address").waitFor();
        await page.getByText(/press Open/).waitFor({ timeout: 30_000 });
        await shot("browser-idle");
        await page.getByLabel("Address").fill("example.com");
        await shot("browser-address-typed");
        await page.getByRole("button", { name: "Open", exact: true }).click();
        await shot("browser-opening");
        const img = page.locator(".ui-screen-live img").first();
        await img.waitFor({ timeout: 90_000 });
        await page.waitForTimeout(1500);
        await shot("browser-live-page");
        // Tap "Learn more" on the page itself: the live page is clickable.
        const bb = (await img.boundingBox())!;
        const at = { x: bb.x + bb.width * 0.5, y: bb.y + bb.height * 0.934 };
        if (vp.touch) await page.touchscreen.tap(at.x, at.y);
        else await page.mouse.click(at.x, at.y);
        await page
          .waitForFunction(
            () =>
              (
                document.querySelector('input[aria-label="Address"]') as HTMLInputElement
              )?.placeholder?.includes("iana"),
            null,
            { timeout: 45_000 },
          )
          .catch(() => undefined);
        await page.waitForTimeout(1500);
        await shot("browser-after-tap", "tapped the page's own link");
        await page.getByRole("button", { name: "Close the browser" }).click();
        await page.getByText(/is closed/).waitFor({ timeout: 30_000 });
        await shot("browser-closed");
      });
    }

    // C. The owner, on a Loki with no runner behind it: the home terminal
    //    must give up with a sentence and a button, not spin forever.
    const owner = process.env.WALK_OWNER_EMAIL;
    if (owner) {
      await person("owner", async (page, shot) => {
        await signIn(page, owner);
        await page.goto(`${BASE}/terminal`, { timeout: 120_000 });
        await page.waitForTimeout(8_000);
        await shot("owner-terminal");
        await page.goto(`${BASE}/machines`);
        await page.getByText("Loki Cloud").first().waitFor({ timeout: 60_000 });
        await shot("owner-machines");
      });
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(out, "app-walk-measure.md"), report.join("\n"));
  console.log(`\n${out}/app-walk-measure.md`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
