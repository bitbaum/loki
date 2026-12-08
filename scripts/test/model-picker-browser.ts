import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import {
  describeChatModel,
  modelFamily,
  olderVersions,
  partitionModelOptions,
} from "@/lib/loki/models";

async function main() {
  // A model's name without its packaging tokens, and the router's "free" id
  // as what it is (owner audit, 2026-11-12: "Gemma 4 31B It", a model "Free").
  assert.equal(describeChatModel("google/gemma-4-31b-it:free").name, "Gemma 4 31B");
  assert.equal(
    describeChatModel("nvidia/nemotron-3-super-120b-a12b:free").name,
    "Nemotron 3 Super 120B",
  );
  assert.equal(describeChatModel("openrouter/free").name, "Any free model");
  // A version is one number (the composer chip read "Claude Sonnet 5 5", 2026-12-08).
  assert.equal(describeChatModel("claude-sonnet-5-5").name, "Claude Sonnet 5.5");
  // Families: the newest of each on a key up front, the rest folded.
  assert.deepEqual(modelFamily("claude-opus-5-5"), { family: "claude-opus", version: [5, 5] });
  assert.deepEqual(modelFamily("grok-4.8-fast-20261201"), { family: "grok-fast", version: [4, 8] });
  const own = (id: string) => ({ id: `anthropic/${id}`, provider: "Anthropic", model: id });
  const rows = ["claude-opus-4-8", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"].map(
    own,
  );
  assert.deepEqual(
    [...olderVersions(rows)].sort(),
    ["anthropic/claude-opus-4-8", "anthropic/claude-opus-5"],
    "Opus 5.5 is the newest Opus; Sonnet 5.5 is alone in its family",
  );
  assert.equal(
    olderVersions(rows, "anthropic/claude-opus-4-8").has("anthropic/claude-opus-4-8"),
    false,
    "the model someone picked stays up front",
  );
  const options = [
    { id: "gpt-oss-120b", provider: "groq", label: "GPT", usable: true },
    {
      id: "xai/grok-4.7",
      provider: "xAI",
      label: "Grok 4.7",
      model: "grok-4.7",
      usable: true,
      own: true,
    },
    { id: "gemini-flash", provider: "google", label: "Gemini", usable: false, reason: "Add a key" },
  ];
  // A model a key would unlock: a link to the way there, in its own group.
  const lockedRow = {
    id: "anthropic/claude-mythos-5-2",
    provider: "Anthropic",
    label: "Claude Mythos 5.2",
    usable: false,
    reason: "Not on your Anthropic key.",
    model: "claude-mythos-5-2",
    unlockHref: "/models?lab=anthropic",
  };
  // Served on top of `options`: an older Grok on the same key (folds under
  // "Older versions") and enough free rows for the list to get a search.
  const olderGrok = {
    id: "xai/grok-4.1",
    provider: "xAI",
    label: "Grok 4.1",
    model: "grok-4.1",
    usable: true,
    own: true,
  };
  const moreFree = Array.from({ length: 8 }, (_, i) => ({
    id: `free-model-${i + 1}`,
    provider: "openrouter",
    label: `Free ${i + 1}`,
    usable: true,
  }));
  const exhausted = [
    { id: "groq/gpt-oss-120b", state: "exhausted" as const, note: "Out of free budget" },
  ];
  const ownDuplicate = { ...options[0], own: true, provider: "Groq" };
  assert.equal(
    partitionModelOptions([...options, ownDuplicate], exhausted).available.find(
      (o) => o.id === ownDuplicate.id,
    )?.own,
    true,
  );
  assert.equal(partitionModelOptions([...options, ownDuplicate], exhausted).unavailable.length, 1);
  assert.deepEqual(
    partitionModelOptions(options, [], "spent").available.map((o) => o.id),
    ["xai/grok-4.7"],
    "a spent user share cannot expose free choices as ready, while own keys remain available",
  );
  assert.ok(
    partitionModelOptions(options, [
      { ...exhausted[0], state: "skipped", note: "Last prompt was too large" },
    ]).available.some((o) => o.id === "gpt-oss-120b"),
    "a previous prompt-size skip is not measured exhaustion for the next request",
  );
  const js = (
    await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "tsx",
        contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {ModelPicker} from './src/components/loki/ModelPicker';
    function Harness(){const [value,setValue]=React.useState();return <ModelPicker value={value} onChange={(m)=>{window.picked=m??'auto';setValue(m)}}/>}
    createRoot(document.getElementById('app')).render(<Harness/>);
  `,
      },
      bundle: true,
      write: false,
      jsx: "automatic",
      format: "iife",
      define: { "process.env.NODE_ENV": "'production'" },
    })
  ).outputFiles[0].text;
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    if (process.env.CI) throw error;
    console.log("↷ model picker skipped: Chromium unavailable; CI runs it");
    return;
  }
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    let budgetCalls = 0,
      modelCalls = 0;
    let failModels = false;
    await page.route("http://loki.fixture/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/loki/models") {
        modelCalls++;
        return route.fulfill({
          status: failModels ? 503 : 200,
          contentType: "application/json",
          body: JSON.stringify(
            failModels
              ? { error: "offline" }
              : {
                  options: [...options, olderGrok, ...moreFree, lockedRow],
                  autoSummary: null,
                  autoStartsAt: "groq/gpt-oss-120b",
                  addKeyHref: "/models",
                },
          ),
        });
      }
      if (path === "/api/ai/budget") {
        const call = ++budgetCalls;
        // Deliberately finishes after models: the old effect cleaned up on
        // setData and dropped this response, leaving stale choices enabled.
        await new Promise((resolve) => setTimeout(resolve, 300));
        return route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            headline: `Budget reading ${call}`,
            freePool: { state: "ok", line: `Free budget ${call}`, short: `${call} left` },
            ownKeys: [],
            // Read once on load and again on every open: the first two readings say spent.
            models: call <= 2 ? exhausted : [{ ...exhausted[0], state: "known", note: null }],
          }),
        });
      }
      return route.fulfill({ contentType: "text/html", body: '<main id="app"></main>' });
    });
    await page.goto("http://loki.fixture/");
    await page.addScriptTag({ content: js });
    const trigger = page.locator(".ui-loki-model-trigger");
    // What is left is on the button itself, before anything is opened.
    await trigger.getByText("1 left").waitFor();
    assert.equal(budgetCalls, 1);
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Loki answers with" });
    await dialog.getByText("Budget reading 2", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: /Grok 4.7/ }).isEnabled(), true);
    // Newest of a family up front; the older version a tap away.
    assert.equal(await dialog.getByRole("button", { name: /Grok 4\.1/ }).isVisible(), false);
    await dialog.getByText("Older versions (1)", { exact: true }).click();
    assert.equal(await dialog.getByRole("button", { name: /Grok 4\.1/ }).isVisible(), true);
    // With an own key, the free models are folded too.
    assert.equal(await dialog.getByRole("button", { name: /^Model 3/ }).isVisible(), false);
    // A long list gets a search; typing shows matches from every group.
    const search = dialog.getByRole("searchbox", { name: "Search models" });
    await search.fill("free 3");
    await dialog.getByRole("button", { name: /^Model 3/ }).waitFor({ timeout: 5000 });
    assert.equal(await dialog.getByRole("button", { name: /Grok 4\.7/ }).count(), 0);
    await search.fill("");
    assert.equal(await dialog.getByRole("button", { name: /GPT-OSS 120B/ }).isVisible(), false);
    await dialog.getByText("Unavailable right now (2)", { exact: true }).click();
    // The locked model is not in "Unavailable right now"; it has its own group of links.
    await dialog.getByText("Unlock more models (1)", { exact: true }).click();
    const unlock = dialog.getByRole("link", { name: /Claude Mythos 5.2/ });
    assert.equal(await unlock.getAttribute("href"), "/models?lab=anthropic");
    assert.equal(await dialog.getByRole("button", { name: /GPT-OSS 120B/ }).isDisabled(), true);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await trigger.click();
    await dialog.getByText("Budget reading 3", { exact: true }).waitFor();
    assert.equal(modelCalls, 2);
    // Closing reads nothing; each open reads once.
    assert.equal(budgetCalls, 3);
    await dialog.getByText(/^Free models \(\d+\)$/).click();
    await dialog.getByRole("button", { name: /GPT-OSS 120B/ }).click();
    assert.equal(await page.evaluate("window.picked"), "gpt-oss-120b");
    assert.equal(await dialog.count(), 0);

    failModels = true;
    await page.locator(".ui-loki-model-trigger").click();
    await page.getByRole("alert").waitFor();
    failModels = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await dialog.getByRole("button", { name: /Grok 4.7/ }).waitFor();
    await dialog.getByText("Free budget 5", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 0);
    assert.equal(
      await page.evaluate(() => document.body.classList.contains("fc-overlay-open")),
      false,
    );
    console.log(
      "✓ count on the button, delayed budget, quota grouping, reopen freshness, selection, retry and sheet dismissal",
    );
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
