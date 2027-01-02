"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { TerminalMobileShell } from "@/components/terminal/TerminalMobileShell";
import { TerminalSurface } from "@/components/terminal/TerminalSurface";
import { ProviderChip } from "@/components/terminal/ProviderStatus";
import type { TerminalSource } from "@/config/terminal-modes";
import { isValidUuid } from "@/lib/utils";

/** Legacy deep links used `source=server` for the cloud builder. Kept mapping
 *  so existing links (push notifications, bookmarks) still
 *  land on the right source after the rename to the mode SSOT. */
function parseSource(value: string | null): TerminalSource | undefined {
  if (value === "machine") return "machine";
  if (value === "cloud" || value === "server") return "cloud";
  if (value === "shell") return "shell";
  return undefined;
}

/** Client boundary for /terminal — owns mobile expand state and URL deep links. */
export function TerminalPageClient({ local }: { local: boolean }) {
  const current = useSearchParams();
  // The page rewrites its own address as sessions are opened. Only an address
  // from outside (a link, Back) starts the terminal anew.
  const [own, setOwn] = useState<string | null>(null);
  const [opened, setOpened] = useState({ seen: current, from: current, times: 0 });
  if (current !== opened.seen) {
    const mine = own === `/terminal?${current}`;
    const same = current.toString() === opened.seen.toString();
    setOpened({
      seen: current,
      from: mine || same ? opened.from : current,
      times: mine || same ? opened.times : opened.times + 1,
    });
  }
  const searchParams = opened.from;
  const initialSource = parseSource(searchParams.get("source"));
  const rawMachine = searchParams.get("machine")?.trim();
  const initialMachineId =
    rawMachine && rawMachine.length <= 120 && /^[A-Za-z0-9._:-]+$/.test(rawMachine)
      ? rawMachine
      : null;
  const initialProject = searchParams.get("project");
  const initialTab = initialProject ?? searchParams.get("tab");
  const runParam = searchParams.get("run");
  const initialRunId = runParam && isValidUuid(runParam) ? runParam : null;
  // `?view=` is read by useTerminalView; it is in the key so a Watch link to
  // the other view of an open page remounts onto it.
  const initialView = searchParams.get("view");
  // `?q=` — words for the rail's composer, from "Continue in Loki" on the
  // owner's site. Nothing is sent until they press send.
  const initialPrompt = searchParams.get("q")?.trim().slice(0, 4000) || null;
  const surfaceKey = `${opened.times}:${initialSource ?? "default"}:${initialMachineId ?? ""}:${initialTab ?? ""}:${initialRunId ?? ""}:${initialView ?? ""}:${initialPrompt ? "q" : ""}`;

  return (
    <TerminalMobileShell>
      {({ immersive, toggleImmersive }) => (
        <TerminalSurface
          key={surfaceKey}
          local={local}
          immersive={immersive}
          onToggleImmersive={toggleImmersive}
          initialSource={initialSource}
          initialProject={initialProject}
          initialMachineId={initialMachineId}
          initialTab={initialTab}
          initialRunId={initialRunId}
          initialExplain={searchParams.get("explain") === "1"}
          initialPrompt={initialPrompt}
          initialNew={searchParams.get("new") === "1"}
          onAddress={setOwn}
          toolbarExtra={<ProviderChip />}
        />
      )}
    </TerminalMobileShell>
  );
}
