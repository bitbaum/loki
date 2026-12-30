/** End this person's live sessions, then leave. A failed end still signs out. */
export async function endRemoteSessionsThen(next: () => void): Promise<void> {
  await fetch("/api/remote/sessions", { method: "DELETE" }).catch(() => {});
  next();
}
