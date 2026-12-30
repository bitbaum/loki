"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import artifacts from "@/config/desktop-artifacts.json";
import { CopyLine } from "@/components/ui/copy-line";
import { APP_DOMAIN, APP_URL } from "@/config/brand";
import { MACHINES_COPY } from "@/config/machines";
import { DESKTOP_DOWNLOAD, type DesktopDownloadPlatform } from "@/config/marketing-content";
import { useClientPlatform } from "@/lib/client-platform";

const C = MACHINES_COPY.add.get;

/**
 * Adding the computer in front of you: one download for the system it runs,
 * and what to press after it. On a phone: where to go on the computer.
 */
export function GetLokiHere({ primary = true }: { primary?: boolean }) {
  const { system, handheld } = useClientPlatform();
  const [macCurrent, setMacCurrent] = useState<boolean | null>(null);
  useEffect(() => {
    if (system !== "mac" || handheld) return;
    let active = true;
    const read = async (name: string) => {
      const response = await fetch(artifacts.path + "/" + name, { cache: "no-store" });
      if (!response.ok) return null;
      const text = await response.text();
      return /^version:\s*['"]?([0-9]+(?:\.[0-9]+)*)/m.exec(text)?.[1] ?? null;
    };
    Promise.all([read(artifacts.linux.manifest), read(artifacts.mac.manifest)])
      .then(([linux, mac]) => {
        if (active) setMacCurrent(Boolean(mac && mac === linux));
      })
      .catch(() => {
        if (active) setMacCurrent(false);
      });
    return () => {
      active = false;
    };
  }, [system, handheld]);
  if (handheld)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-text-secondary">{C.onPhone(`${APP_DOMAIN}/download`)}</p>
        <CopyLine label="Copy the address" text={`${APP_URL}/download`} />
      </div>
    );
  const platforms: DesktopDownloadPlatform[] = DESKTOP_DOWNLOAD.platforms;
  const mine = platforms.find((p) => p.id === system);
  if (mine?.status !== "ready") return <Link href="/download">{C.other}</Link>;
  if (mine.id === "mac" && macCurrent !== true) return <Link href="/download">{C.other}</Link>;
  return (
    <div className="flex flex-col gap-3">
      <a
        href={mine.primary.url}
        className={`${primary ? "ui-btn-primary" : "ui-btn-secondary"} min-h-11 self-start`}
      >
        {C.button(mine.label)}
      </a>
      <ol className="ui-msteps">
        <li>{mine.open}</li>
        <li>{C.connect}</li>
      </ol>
      <InstallLine platform={mine} />
      <p className="text-sm text-text-tertiary">
        <Link href="/download" className="underline underline-offset-2">
          {C.other}
        </Link>
      </p>
    </div>
  );
}

/** The one line for a terminal: needed on a Mac, a way out on Linux, nothing on Windows. */
export function InstallLine({
  platform,
}: {
  platform: Extract<DesktopDownloadPlatform, { status: "ready" }>;
}) {
  if (!platform.command) return null;
  if (platform.commandNeeded)
    return <CopyLine label="Copy the line" text={platform.command} className="text-start" />;
  return (
    <details className="ui-cleanup-group text-start">
      <summary>{C.terminal}</summary>
      <CopyLine label="Copy the line" text={platform.command} className="mt-2" />
    </details>
  );
}
