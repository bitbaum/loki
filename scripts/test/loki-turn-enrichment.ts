import assert from "node:assert/strict";
import {
  compactTurnHistory,
  enrichLokiTurn,
  readModelTier,
  readScreenSuggestions,
} from "@/lib/loki/turn-enrichment";

function testCompaction(): void {
  const hugeLog = "x".repeat(2500);
  const history = Array.from({ length: 14 }, (_, i) => ({
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: i === 1 ? `Tool output:\n${hugeLog}` : `Turn ${i}`,
  }));

  const small = compactTurnHistory(history, "llama-3.1-8b-instant");
  assert.ok(small.history.length <= 8, "small models keep bounded history turns");
  assert.equal(small.budget.windowTokens, 8_000, "small models get 8k window budget");

  const frontier = compactTurnHistory(history, "claude-opus-4-6");
  assert.ok(frontier.history.length >= small.history.length, "frontier keeps >= small history");
  assert.equal(frontier.budget.windowTokens, 128_000);
}

function testScreenSuggestionsAndTier(): void {
  const explicit = enrichLokiTurn({
    userMessage: "Where do I add my OpenAI key?",
    assistantText:
      "You can add your own API key in the Models page.\n\nSCREEN: models | Configure BYOK API keys and routing",
    currentRoute: "/loki",
    modelName: "llama-3.1-8b-instant",
  });

  assert.equal(explicit.cleanedText, "You can add your own API key in the Models page.");
  assert.equal(explicit.screenSuggestions.length, 1);
  assert.equal(explicit.screenSuggestions[0]?.href, "/models");
  assert.equal(explicit.screenSuggestions[0]?.reason, "Configure BYOK API keys and routing");
  assert.equal(explicit.modelTier, "small");
  assert.equal(explicit.offerEscalation, true);

  const fallback = enrichLokiTurn({
    userMessage: "My laptop runner looks offline, where do I check machines?",
    assistantText: "Let me check your connected builders.",
    currentRoute: "/loki",
    modelName: "claude-opus-4-6",
  });
  assert.ok(
    fallback.screenSuggestions.some((s) => s.id === "compute"),
    "deterministic navigator suggests /compute for runner health queries",
  );
  assert.equal(fallback.modelTier, "frontier");
  assert.equal(fallback.offerEscalation, false);

  const suppressed = enrichLokiTurn({
    userMessage: "Open machines compute runner health",
    assistantText: "You are already looking at machines.",
    currentRoute: "/compute",
    modelName: "gpt-4o",
  });
  assert.ok(
    !suppressed.screenSuggestions.some((s) => s.href === "/compute"),
    "never suggests the route the user is already viewing",
  );

  const parsed = readScreenSuggestions({
    screenSuggestions: [
      { id: "models", label: "Models", href: "/models", reason: "Keys" },
      { id: "bad", label: "Bad", href: "https://evil.example", reason: "External" },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(readModelTier({ modelTier: "small" }), "small");
  assert.equal(readModelTier({ modelTier: "unknown" }), null);
}

testCompaction();
testScreenSuggestionsAndTier();
console.log("loki-turn-enrichment tests passed");
