import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * hsl(var(--x)) is right for a token that holds three numbers and dropped by
 * the browser, without a word, for one that holds a whole colour. The chat's
 * main button was invisible in three products that way (2026-12-26).
 */
it("only tokens that hold three numbers are wrapped in hsl()", () => {
  const tokens = readFileSync(
    createRequire(import.meta.url).resolve("@bitbaum/design-tokens/tokens.css"),
    "utf8",
  );
  const holds = (name: string): string[] =>
    [...tokens.matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g"))].flatMap(([, value]) => {
      const other = /^var\((--[\w-]+)\)$/.exec(value!.trim());
      return other ? holds(other[1]!) : [value!.trim()];
    });
  const wrong = [
    ...readFileSync("app/globals.css", "utf8").matchAll(/hsl\(var\((--[\w-]+)\)/g),
  ].flatMap(([, name]) => holds(name!).filter((v) => !/^[\d.]+ [\d.]+% [\d.]+%$/.test(v)));
  expect(wrong).toEqual([]);
});
