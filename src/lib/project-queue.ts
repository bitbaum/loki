/**
 * The rules of a project's "Up next" list. Each change names the ITEM, never
 * its place: the queue may have moved on the server since the page read it.
 */

/** One readable line for a queued instruction. */
export function firstLineOf(prompt: string): string {
  const line = prompt.split("\n").find((l) => l.trim());
  return (line ?? "").replace(/^[#>*\-\s]+/, "").trim() || "Queued work";
}

/** The queue without the first copy of this item. */
export function removeFromQueue(queue: readonly string[], item: string): string[] {
  const at = queue.indexOf(item);
  return at < 0 ? [...queue] : queue.filter((_, i) => i !== at);
}

/** The same queue with this item at the front; unchanged when it has gone. */
export function runFirst(queue: readonly string[], item: string): string[] {
  return queue.includes(item) ? [item, ...removeFromQueue(queue, item)] : [...queue];
}
