/** Hide production list rows that are clearly test fixtures (R134 item 8). */
export function isTestFixtureText(value: string | null | undefined): boolean {
  const text = value?.trim() ?? "";
  if (/QA TEST/i.test(text) || /lokitest/i.test(text)) return true;
  // "TEST from the QA bot", "TEST NOTE from the 3 November walk".
  if (/^TEST(?: NOTE)?\b[:,]? +(?:from|by)\b/.test(text)) return true;
  // Nothing but the word: "test", "Testing 123", "This is just a test." A report
  // that only mentions one ("the test page is broken") is a real report.
  return /^(?:this is (?:just |only )?a )?test(?:ing)?[\s\d.!]*$/i.test(text);
}
