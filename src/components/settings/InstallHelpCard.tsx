"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { installDeviceOf, installHelpFor, type InstallHelp } from "@/lib/install-help";
import { useInstallPrompt } from "@/hooks/use-install-prompt";

const noop = () => () => undefined;

/** What this device is, read once the page is in a browser. */
function useInstallHelp(): InstallHelp | null {
  const key = useSyncExternalStore(
    noop,
    () => {
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      return `${installDeviceOf(navigator.userAgent)}:${standalone ? 1 : 0}`;
    },
    () => null,
  );
  if (!key) return null;
  const [device, standalone] = key.split(":");
  return installHelpFor({
    device: device as "iphone" | "android" | "computer",
    standalone: standalone === "1",
  });
}

/** Settings › You and Notifications: how to install Loki on the device in hand. */
export function InstallHelpCard() {
  const help = useInstallHelp();
  const prompt = useInstallPrompt();
  const insideDesktop = useSyncExternalStore(
    noop,
    () => Boolean(window.lokiDesktop ?? window.fleetRunner),
    () => false,
  );
  if (!help) return null;
  return (
    <section className="ui-settings-section" aria-label={help.title}>
      <h2 className="font-medium text-text-primary">{help.title}</h2>
      {prompt.canPrompt && !help.installed && !prompt.installed && (
        <button
          type="button"
          className="ui-btn-primary min-h-11 self-start"
          onClick={() => void prompt.install()}
        >
          Install Loki app
        </button>
      )}
      {help.steps.length > 0 && !prompt.canPrompt && (
        <ol className="ui-install-steps">
          {help.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {help.note && <p className="text-sm text-text-tertiary">{help.note}</p>}
      {!insideDesktop && !help.installed && help.steps.length === 2 && (
        <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
          Get Loki Desktop
        </Link>
      )}
    </section>
  );
}
