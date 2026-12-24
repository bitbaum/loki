/**
 * The landing's first screen while sign-ups are paused, in a real browser
 * with the app's stylesheet (redesign PRD 6.1.1, sheets v5-landing-paused-*):
 * an email and "Join the waitlist" where the composer is otherwise.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17 npx tsx scripts/test/landing-paused-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const ENTRY = `import{HeroWaitlist}from'./src/components/public/HeroWaitlist';
  import{ProductPicture}from'./src/components/public/ProductPicture';
  import{MARKETING_HERO_PRIMARY,MARKETING_HERO_SECONDARY,MARKETING_TAGLINE}from'./src/config/brand';
  window.stage={hero:(p)=><div className="ui-hero"><div className="ui-hero-words">
    <h1 className="ui-hero-title"><span>{MARKETING_HERO_PRIMARY}</span><span className="ui-public-hero-title-dim">{MARKETING_HERO_SECONDARY}</span></h1>
    <p className="ui-hero-lede">{MARKETING_TAGLINE}</p>
    <HeroWaitlist demo={p.demo} closing={p.closing}/>
    <p className="ui-hero-other"><a href="/change" className="ui-public-text-link">Change a website you have →</a></p>
  </div><ProductPicture/></div>};`;

async function main() {
  const ok = await openStage({
    moves: true,
    label: "landing-paused",
    entry: ENTRY,
    routes: { "/api/waitlist": { ok: true } },
  });
  if (!ok) return;
  const refused = await openStage({
    moves: true,
    label: "landing-paused-refused",
    entry: ENTRY,
    routes: {
      "/api/waitlist": {
        status: 429,
        body: { error: "Too many tries from here. Please wait a few minutes." },
      },
    },
  });
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "360-dark", width: 360, height: 800, theme: "dark" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
      { name: "1920-light", width: 1920, height: 1080, theme: "light" },
    ];
    for (const view of views) {
      const page = await ok.page(view);
      const sent: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/waitlist")) sent.push(r.postData() ?? "");
      });
      await ok.mount(page, "hero", { demo: true });
      const form = page.locator(".ui-hero-waitlist");
      await form.waitFor();
      // Two sentences, two lines, and the picture of the product starts on
      // the first screen (R134-13.1).
      const title = page.locator(".ui-hero-title");
      const lines = await title.evaluate(
        (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
      );
      // The size is made for Loki's own font. A stage without it draws a wider
      // stand-in, which may wrap; it must still stay inside its column.
      const ownFont = await title.evaluate(async (el) => {
        await document.fonts.ready;
        // Declared is not loaded, and another text's font is not this one's: the
        // face that counts is the first the headline itself asks for.
        // No named function in here: tsx wraps one in a helper the page lacks.
        const [first = ""] = getComputedStyle(el).fontFamily.split(",");
        const own = first.replace(/["']/g, "").trim().toLowerCase();
        return [...document.fonts].some(
          (face) =>
            face.status === "loaded" &&
            face.family.replace(/["']/g, "").trim().toLowerCase() === own,
        );
      });
      if (ownFont) {
        assert.ok(Math.round(lines) === 2, `${view.name}: the headline is ${lines} lines`);
      }
      for (const line of await title.locator("span").all()) {
        const box = await line.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return { words: range.getBoundingClientRect().width, room: el.clientWidth };
        });
        assert.ok(box.words <= box.room + 1, `${view.name}: the headline fits its column`);
      }
      // The field to type an address in is wide enough to read one.
      const field = await form.locator("input[type=email]").boundingBox();
      assert.ok(field && field.width >= 200, `${view.name}: the field is ${field?.width} px wide`);
      const picture = await page.locator(".ui-hero-pic-window").boundingBox();
      assert.ok(
        picture && picture.y < view.height - 120,
        `${view.name}: the picture starts at ${picture?.y} on a ${view.height} px screen`,
      );
      // The picture plays and says what is happening; Pause holds it still.
      const says = page.locator(".ui-hero-pic-says");
      await page.waitForFunction(
        "document.querySelector('.ui-hero-pic-says')?.textContent === 'You say what you want.'",
        undefined,
        { timeout: 8000 },
      );
      const pause = page.getByRole("button", { name: "Pause the example" });
      const size = await pause.boundingBox();
      assert.ok(size && size.height >= 44 && size.width >= 44, `${view.name}: a finger's size`);
      await pause.click();
      await page.getByRole("button", { name: "Play the example" }).waitFor();
      const held = await page.locator(".ui-hero-pic-window").innerText();
      await page.waitForTimeout(1200);
      assert.equal(await page.locator(".ui-hero-pic-window").innerText(), held, "it holds still");
      assert.equal(await says.count(), 1);
      const text = (await form.innerText()).replace(/\s+/g, " ");
      // The one action, the reason, and where the email goes.
      await form.getByRole("button", { name: "Join the waitlist" }).waitFor();
      assert.match(
        text,
        /Sign-up is paused for now\. Leave your email, and we'll invite you when it reopens\./,
      );
      assert.match(text, /We'll only use your email .* deleted whenever you ask\. Privacy/);
      assert.equal(
        await form.getByRole("link", { name: "Privacy" }).getAttribute("href"),
        "/privacy#waitlist",
      );
      assert.equal(
        await form
          .getByRole("link", { name: "Already have an account? Sign in" })
          .getAttribute("href"),
        "/sign-in",
      );
      await form.getByRole("link", { name: "Explore the demo" }).waitFor();
      // The field has a name a screen reader says, and the phone's email keyboard.
      const email = form.getByLabel("Email");
      assert.equal(await email.getAttribute("type"), "email");
      assert.equal(await email.getAttribute("autocomplete"), "email");
      // The trap is out of sight and out of the tab order.
      const trap = form.locator(".ui-waitlist-trap input");
      assert.equal(await trap.getAttribute("tabindex"), "-1");
      assert.ok(((await trap.boundingBox())?.x ?? 0) < 0, "the trap is off the screen");
      // (A link inside a sentence, "Privacy", is exempt from the size rule.)
      if (view.width < 768)
        for (const control of await form
          .locator("button, input[type=email], a.ui-public-text-link")
          .all()) {
          const box = await control.boundingBox();
          assert.ok(box && box.height >= 44, `${view.name}: a control is under 44 px high`);
        }
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.waitForTimeout(900);
        await page.screenshot({ path: path.join(WALK_DIR, `landing-paused-${view.name}.png`) });
      }
      // Joining: the email and nothing else is sent; the same words as the waitlist page after.
      await email.fill("anna@example.com");
      await form.getByRole("button", { name: "Join the waitlist" }).click();
      await form.getByText("Check your inbox").waitFor();
      assert.deepEqual(JSON.parse(sent[0]!), { email: "anna@example.com" });
      assert.match(await form.innerText(), /We sent a link to confirm your address\./);
      assert.equal(await form.getAttribute("role"), "status", "the answer is announced");
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, `landing-paused-sent-${view.name}.png`),
        });
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
    // In the block that ends a page: the field, the button and the privacy
    // line; the block says why above it, and the header offers Sign in.
    {
      const page = await ok.page({ width: 390, height: 844, theme: "dark" });
      await ok.mount(page, "hero", { demo: true, closing: true });
      const form = page.locator(".ui-hero-waitlist");
      await form.getByRole("button", { name: "Join the waitlist" }).waitFor();
      assert.equal(await form.getByRole("link", { name: /Sign in/ }).count(), 0);
      assert.equal(await form.getByRole("link", { name: "Explore the demo" }).count(), 0);
      assert.doesNotMatch(await form.innerText(), /Sign-up is paused for now/);
      assert.equal(await form.getByRole("link", { name: "Privacy" }).count(), 1);
      await page.close();
    }
    // A browser that joined, or signed in before, is not asked again.
    for (const [kept, title, way] of [
      ["listed", "You're on the list", "Use another email"],
      ["account", "Welcome back", "Join the waitlist"],
    ] as const) {
      const page = await ok.page({ width: 390, height: 844, theme: "dark" });
      await page.evaluate(`localStorage.setItem("loki-visitor", "${kept}")`);
      await ok.mount(page, "hero", { demo: true });
      const form = page.locator(".ui-hero-waitlist");
      await form.getByText(title).waitFor();
      assert.equal(await form.locator("input").count(), 0, `${kept}: no form`);
      assert.equal(await form.getByRole("link", { name: /Sign in/ }).count(), 1);
      await form.getByRole("button", { name: way }).click();
      await form.getByLabel("Email").waitFor();
      await page.evaluate("localStorage.clear()");
      await page.close();
    }
    // Without the demo: no link to it. Refused: the server's own words, the email kept.
    if (refused) {
      const page = await refused.page({ width: 390, height: 844, theme: "dark" });
      await refused.mount(page, "hero", { demo: false });
      const form = page.locator(".ui-hero-waitlist");
      await form.waitFor();
      assert.equal(await form.getByRole("link", { name: "Explore the demo" }).count(), 0);
      await form.getByLabel("Email").fill("anna@example.com");
      await form.getByRole("button", { name: "Join the waitlist" }).click();
      await form.getByRole("alert").waitFor();
      assert.equal(
        await form.getByRole("alert").innerText(),
        "Too many tries from here. Please wait a few minutes.",
      );
      assert.equal(await form.getByLabel("Email").inputValue(), "anna@example.com");
      await page.close();
    }
  } finally {
    await ok.close();
    await refused?.close();
  }
  console.log("landing-paused-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
