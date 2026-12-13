/**
 * Runs on Loki's own site only. It tells the page the extension is here
 * (a data attribute the /fill page reads) and forwards a hand-off the page
 * posts — from this window, on this origin — to the background.
 */
import { BROWSER_EXTENSION } from "@/config/browser-tasks";
import { api } from "./api";

document.documentElement.dataset[BROWSER_EXTENSION.marker] = "1";

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data = event.data as { type?: string; recipe?: unknown; params?: unknown } | null;
  if (!data || data.type !== BROWSER_EXTENSION.request) return;
  void api.runtime
    .sendMessage({ kind: "start", recipe: data.recipe, params: data.params })
    .then((reply) => window.postMessage({ type: BROWSER_EXTENSION.reply, reply }, location.origin))
    .catch((e: Error) =>
      window.postMessage(
        { type: BROWSER_EXTENSION.reply, reply: { ok: false, error: e.message } },
        location.origin,
      ),
    );
});

// Keep the "send pages" key fresh: fetched here, on Loki's own origin, where
// the person's session is sent; the background keeps it for the toolbar button
// (background.ts sendPageToLoki). A week before it ends, a fresh one.
const WEEK_MS = 7 * 24 * 60 * 60_000;
void api.runtime
  .sendMessage({ kind: "own-page-key-status" })
  .then(async (status) => {
    const expiresAt = (status as { expiresAt?: number | null } | null)?.expiresAt ?? 0;
    if (expiresAt - Date.now() > WEEK_MS) return;
    const res = await fetch("/api/browser/own-page/key", { credentials: "same-origin" });
    if (!res.ok) return; // not signed in: the button says so when pressed
    const made = (await res.json()) as { key?: string; expiresAt?: number };
    if (made.key && made.expiresAt)
      await api.runtime.sendMessage({
        kind: "own-page-key",
        key: made.key,
        expiresAt: made.expiresAt,
      });
  })
  .catch(() => {});
