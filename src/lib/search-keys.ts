/** The keys that open the search, as this computer's keyboard names them. */
export function searchKeys(): string {
  return typeof navigator !== "undefined" && /mac/i.test(navigator.platform) ? "⌘K" : "Ctrl K";
}
