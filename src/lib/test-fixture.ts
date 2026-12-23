/** Hide production list rows that are clearly test fixtures (R134 item 8). */
export function isTestFixtureText(value: string | null | undefined): boolean {
  const text = value?.trim() ?? "";
  return /QA TEST/i.test(text) || /lokitest/i.test(text);
}
