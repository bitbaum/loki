/** Which computer a page is open on, as far as the browser says. Browser only. */
import { useSyncExternalStore } from "react";
import { browserSystem, saysTlonix } from "@/lib/linux-install";

export type ClientPlatform = {
  system: "linux" | "mac" | "win";
  handheld: boolean;
  tlonix: boolean;
};

type UaData = { platform?: string };

function hints(): { uaPlatform?: string } {
  const data = (navigator as Navigator & { userAgentData?: UaData }).userAgentData;
  return { uaPlatform: data?.platform };
}

function readHere(): ClientPlatform {
  return {
    ...browserSystem({
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      ...hints(),
    }),
    tlonix: saysTlonix(navigator.userAgent),
  };
}

// One object for the whole visit: a new one on every read would render forever.
let read: ClientPlatform | null = null;
const here = () => (read ??= readHere());
const after = (change: () => void) => {
  const timer = window.setTimeout(change, 0);
  return () => window.clearTimeout(timer);
};
const ON_SERVER: ClientPlatform = { system: "linux", handheld: false, tlonix: false };

export const useClientPlatform = (): ClientPlatform =>
  useSyncExternalStore(after, here, () => ON_SERVER);
