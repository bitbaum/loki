/**
 * The contact form under a new site (SiteContactForm), on a phone: it opens by
 * itself when nobody can reach the business, sends exactly what was typed,
 * says why when a detail is refused, and stays folded once there is a way in.
 *
 * Run: npx tsx scripts/test/site-contact-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { chromium } from "playwright";
import tailwind from "@tailwindcss/postcss";

async function main() {
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
  const from = path.resolve("src/app/globals.css");
  const styles = await postcss([tailwind()]).process(fs.readFileSync(from, "utf8"), { from });
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `import React from 'react';import{createRoot}from'react-dom/client';
        import{SiteContactForm}from'./src/components/sites/SiteContactForm';
        const root=createRoot(document.getElementById('app'));let k=0;
        window.mount=(contact,missing)=>root.render(<main className="p-4"><SiteContactForm key={k++} siteId="s1" contact={contact} missing={missing} disabled={false} onSaved={async()=>{window.saved=true}}/></main>);`,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  let browser;
  try {
    browser = await chromium.launch({
      args: ["--no-sandbox"],
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    });
  } catch (error) {
    if (process.env.CI) throw error;
    console.log("↷ site-contact skipped: Chromium unavailable; CI runs it");
    return;
  }
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const sent: unknown[] = [];
    let refuse = true;
    await page.route("**/*", (r) => {
      if (r.request().url().endsWith("/api/sites/s1/contact")) {
        assert.equal(r.request().method(), "PUT");
        sent.push(r.request().postDataJSON());
        return refuse
          ? r.fulfill({ status: 400, json: { error: "That email address is not complete." } })
          : r.fulfill({ json: { ok: true, n: 3 } });
      }
      return r.fulfill({
        contentType: "text/html",
        body: `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles.css}</style><body class="bg-surface-page text-text-primary"><div id="app"></div></body>`,
      });
    });
    await page.goto("http://site.fixture/");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const mount = (contact: object, missing: string[]) =>
      page.evaluate(
        ([c, m]) => (window as unknown as { mount: (c: unknown, m: unknown) => void }).mount(c, m),
        [contact, missing],
      );

    await mount({}, ["phone", "email", "address", "hours"]);
    await page.getByText("Visitors cannot reach you yet").waitFor();
    await page.getByLabel("Phone").fill("044 000 00 00");
    await page.getByLabel("Email").fill("hello@");
    await page.getByLabel("Opening hours").fill("Tue 09:00–12:00\nWed closed");
    const save = page.getByRole("button", { name: "Put it on the site" });
    const box = await save.boundingBox();
    assert.ok(box && box.height >= 44, "the button is a finger high");
    if (process.env.WALK_DIR)
      await page.screenshot({ path: path.join(process.env.WALK_DIR, "site-contact-390.png") });
    await save.click();
    await page.getByRole("alert").getByText("not complete").waitFor();
    assert.equal(await page.getByLabel("Phone").inputValue(), "044 000 00 00", "nothing is lost");
    refuse = false;
    await page.getByLabel("Email").fill("hello@example.ch");
    await save.click();
    await page.waitForFunction(() => (window as unknown as { saved?: boolean }).saved === true);
    assert.deepEqual(sent.at(-1), {
      phone: "044 000 00 00",
      email: "hello@example.ch",
      address: "",
      hours: ["Tue 09:00–12:00", "Wed closed"],
    });

    await mount({ phone: "044 000 00 00" }, ["email", "address", "hours"]);
    await page.getByText("Phone, email, address and hours").waitFor();
    assert.ok(!(await page.getByLabel("Phone").isVisible()), "folded once there is a way in");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.equal(wide, 0, "nothing runs off the side");
    assert.deepEqual(errors, []);
    console.log("✓ site contact form: opens, sends, explains, folds");
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
