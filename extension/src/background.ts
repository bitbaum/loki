/**
 * The extension's background: turns a request from Loki's page into a tab
 * with a task attached, and hands that task to the filler running in the tab.
 *
 * The task is resolved HERE, from the recipe config bundled into the
 * extension, never taken as steps from the page — the same gate Fleet Runner
 * uses (config/browser-tasks.ts). A task belongs to one tab; it is forgotten
 * when the form is ready or the tab closes, so a later visit to the same page
 * is never filled again by surprise.
 */
import { APP_DOMAIN } from "@/config/brand";
import { resolveBrowserTask, type BrowserTask } from "@/config/browser-tasks";
import { api, type ExtensionMessage } from "./api";

const key = (tabId: number) => `task:${tabId}`;

api.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  const message = raw as ExtensionMessage;
  const tabId = sender.tab?.id;
  void (async () => {
    if (message.kind === "start") {
      // Only Loki's own script sends this; it runs on Loki's origin alone
      // (see the manifest), and it re-checks the page origin before sending.
      if (!sender.url?.startsWith(`https://${APP_DOMAIN}/`)) {
        return sendResponse({ ok: false, error: "not from Loki" });
      }
      const task = resolveBrowserTask(message.recipe, message.params);
      if (!task) return sendResponse({ ok: false, error: "unknown recipe or invalid params" });
      const tab = await api.tabs.create({ url: task.url });
      if (tab.id !== undefined) await api.storage.session.set({ [key(tab.id)]: task });
      return sendResponse({
        ok: true,
        title: task.title,
        button: task.handoff.button,
        host: task.host,
      });
    }
    // The "send pages" key, handed over by the script on Loki's own pages
    // (loki.ts) — from Loki's origin only, as "start" above.
    if (message.kind === "own-page-key-status" || message.kind === "own-page-key") {
      if (!sender.url?.startsWith(`https://${APP_DOMAIN}/`)) return sendResponse(null);
      if (message.kind === "own-page-key")
        await api.storage.local.set({
          [OWN_PAGE_KEY]: { key: message.key, expiresAt: message.expiresAt },
        });
      const kept = (await api.storage.local.get(OWN_PAGE_KEY))[OWN_PAGE_KEY] as
        { expiresAt?: number } | undefined;
      return sendResponse({ expiresAt: kept?.expiresAt ?? null });
    }
    if (tabId === undefined) return sendResponse(null);
    if (message.kind === "task-for-tab") {
      const stored = await api.storage.session.get(key(tabId));
      return sendResponse((stored[key(tabId)] as BrowserTask | undefined) ?? null);
    }
    if (message.kind === "finished") {
      await api.storage.session.remove(key(tabId));
      return sendResponse({ ok: true });
    }
    sendResponse(null);
  })();
  return true; // the response is sent asynchronously
});

api.tabs.onRemoved.addListener((tabId) => void api.storage.session.remove(key(tabId)));

/**
 * "Send this page to Loki": the person presses the toolbar button and the tab
 * they are looking at — its address, title and a picture of what is on screen
 * — goes to their own Loki account (src/lib/own-browser-page). One page per
 * press, never in the background: the press is the consent, and `activeTab`
 * gives access to that tab for that moment only. Their own Loki session goes
 * with it (they are signed in to Loki in this browser); without one, the
 * button says to sign in.
 */
export const OWN_PAGE_URL = `https://${APP_DOMAIN}/api/browser/own-page`;
const OWN_PAGE_KEY = "own-page-key";

export async function sendPageToLoki(
  tab: { id?: number; url?: string; title?: string; windowId?: number },
  // The picture of the tab; the press grants it (activeTab). A test passes its own.
  capture: () => Promise<string> = () =>
    api.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 70 }),
): Promise<{ ok: boolean; why?: string }> {
  if (!tab.url || !/^https?:\/\//.test(tab.url))
    return { ok: false, why: "Only web pages can be sent." };
  const image = await capture().catch(() => "");
  if (!image) return { ok: false, why: "This page could not be pictured." };
  // The browser does not send Loki's session cookie with this request
  // (SameSite=Lax), so the key loki.ts fetched on Loki's own pages goes instead.
  const kept = (await api.storage.local.get(OWN_PAGE_KEY))[OWN_PAGE_KEY] as
    { key?: string; expiresAt?: number } | undefined;
  if (!kept?.key || (kept.expiresAt ?? 0) < Date.now())
    return { ok: false, why: "Open Loki in this browser once, signed in, then press it again." };
  const res = await fetch(OWN_PAGE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${kept.key}` },
    body: JSON.stringify({ url: tab.url, title: tab.title ?? "", image }),
  }).catch(() => null);
  if (res?.ok) return { ok: true };
  const body = (await res?.json().catch(() => null)) as { error?: string } | null;
  return { ok: false, why: body?.error ?? "Loki could not be reached." };
}

api.action.onClicked.addListener((tab) => {
  void sendPageToLoki(tab).then(async (r) => {
    await api.action.setBadgeText({ text: r.ok ? "✓" : "!", tabId: tab.id });
    await api.action.setTitle({
      title: r.ok ? "Sent to Loki — open the Terminal to see it" : (r.why ?? "Not sent"),
      tabId: tab.id,
    });
  });
});

// For the end-to-end test only (scripts/test/browser-extension.ts): the same
// path the button takes, callable without a toolbar.
(globalThis as unknown as { __lokiSendPage?: typeof sendPageToLoki }).__lokiSendPage =
  sendPageToLoki;
