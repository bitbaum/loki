"use client";

import Link from "next/link";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import type { TerminalSource } from "@/config/terminal-modes";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import {
  builderWayForward,
  cloudBuilderState,
  downloadIsTheWayForward,
} from "@/lib/builder-way-forward";
import {
  ConnectThisComputer,
  useHideDesktopDownload,
} from "@/components/desktop/ConnectThisComputer";

/**
 * The way forward from an empty terminal whose builder is gated or offline.
 * The hint above it names what to do ("use this computer", "use the cloud
 * builder", "connect Loki Desktop"), so the doing is a button on the same
 * screen, not a sentence to act on somewhere else.
 *
 * Which button leads depends on the account, not the device. "Get Fleet
 * Runner" was the one constant here, and from a second computer it sent the
 * owner — whose cloud builder was online — to a download (2026-10-12).
 */
export function TerminalOfflineActions({
  source,
  presence,
  onSwitch,
}: {
  source: TerminalSource;
  presence: BuilderPresenceSnapshot;
  onSwitch: (next: TerminalSource) => void;
}) {
  const cloud = cloudBuilderState(presence.cloudBuilderAllowed, presence.builderPresence);
  const onMachine = source === "machine";
  const way = builderWayForward({ cloud, waitingOn: onMachine ? "local" : "cloud" });
  const toCloud = onMachine && way === "run-in-cloud";
  const toMachine = source === "cloud";
  const insideDesktop = useHideDesktopDownload();
  const download = downloadIsTheWayForward(way) && !insideDesktop;
  // ONE filled button: the move that works from here. A download is that move
  // only when nothing else is offered; beside a switch it is the quiet
  // second choice. Both are full height — they are the screen's only actions
  // (QA, 2026-12-06: 129×30 and 117×30).
  const downloadLeads = download && !toCloud && !toMachine;
  return (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
      {insideDesktop && <ConnectThisComputer />}
      {toCloud && (
        <button
          type="button"
          className="ui-btn-primary ui-term-cta"
          onClick={() => onSwitch("cloud")}
        >
          {EXECUTOR_COPY.terminal.useCloudBuilder}
        </button>
      )}
      {toMachine && (
        <button
          type="button"
          className="ui-btn-primary ui-term-cta"
          onClick={() => onSwitch("machine")}
        >
          Use this computer
        </button>
      )}
      {download && (
        <Link
          href="/download"
          className={downloadLeads ? "ui-btn-primary ui-term-cta" : "ui-btn-ghost ui-term-cta"}
        >
          Get Loki Desktop
        </Link>
      )}
    </div>
  );
}
