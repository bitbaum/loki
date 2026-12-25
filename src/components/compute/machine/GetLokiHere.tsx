"use client";

import Link from "next/link";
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
