/** Which computer a page is open on, as far as the browser says. Browser only. */
import { useSyncExternalStore } from "react";

export type ClientPlatform = { system: "linux" | "mac" | "win"; handheld: boolean };

/** Phones and tablets first: an Android names Linux, and an iPhone "like Mac OS X". */
function isHandheld(): boolean {
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPod|IEMobile|Opera Mini|Mobile|iPad/i.test(ua)) return true;
  // iPadOS reports a desktop Safari; only its touch points give it away.
  return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

function systemOf(): ClientPlatform["system"] {
  const said = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
  if (said.includes("win")) return "win";
  return said.includes("mac") ? "mac" : "linux";
}

// One object for the whole visit: a new one on every read would render forever.
let read: ClientPlatform | null = null;
const here = () => (read ??= { system: systemOf(), handheld: isHandheld() });
const after = (change: () => void) => {
  const timer = window.setTimeout(change, 0);
  return () => window.clearTimeout(timer);
};
const ON_SERVER: ClientPlatform = { system: "linux", handheld: false };

export const useClientPlatform = (): ClientPlatform =>
  useSyncExternalStore(after, here, () => ON_SERVER);
