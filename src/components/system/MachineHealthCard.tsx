import Link from "next/link";
import { MACHINES_COPY } from "@/config/machines";
import { diskLine, memoryLine, swapLine } from "@/lib/status/model";
import { readStatus } from "@/lib/status/read";
import { cn } from "@/lib/utils";
import { SystemBlock, SystemBlockHeader } from "./SystemBlock";

/** How long ago the readings are, in words that stay true for a slow page. */
function readAgo(at: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (minutes < 1) return "read just now";
  return minutes === 1 ? "read 1 minute ago" : `read ${minutes} minutes ago`;
}

/**
 * Each computer Compute already names, in plain words (sheet u-machine-health):
 * memory, swap, disk and load from the last reading. A computer that has not
 * sent those readings is still listed, so Health and Compute name the same
 * machines.
 */
export async function MachineHealthCard({ userId }: { userId: string }) {
  const status = await readStatus(userId).catch(() => null);
  if (!status) return null;
  const now = new Date().getTime();
  const all = status.machines;
  return (
    <SystemBlock>
      <SystemBlockHeader
        title="Your computers"
        right={
          <Link href="/compute" className="text-xs text-text-tertiary underline underline-offset-2">
            All computers
          </Link>
        }
      />
      {all.length === 0 ? (
        <p className="text-sm text-text-muted">
          No computer has sent a reading yet. Open Loki Desktop on one and its readings show here.
        </p>
      ) : (
        all.map((m) => {
          const memory = memoryLine(m);
          const swap = swapLine(m);
          const disk = diskLine(m);
          const load =
            m.load1 === null
              ? null
              : `Load ${m.load1.toFixed(2)}${m.cores ? ` · ${m.cores} cores` : ""}`;
          const lines = [
            memory ? { name: "Memory", text: memory, look: false } : null,
            swap ? { name: "Swap", text: swap, look: false } : null,
            disk ? { name: "Disk", text: disk, look: false } : null,
            load ? { name: "Load", text: load, look: false } : null,
          ].filter((line): line is { name: string; text: string; look: boolean } => Boolean(line));
          const seen = m.lastSeen ? readAgo(m.lastSeen, now) : null;
          return (
            <div key={`${m.channel}:${m.name ?? "computer"}`} className="ui-mhealth">
              <h3 className="ui-mhealth-name">
                {m.channel === "cloud" ? MACHINES_COPY.loki.title : (m.name ?? "Computer")}
                <span>
                  {lines.length > 0
                    ? m.on
                      ? (seen ?? "On")
                      : `Off · last reading ${seen ?? "not timed"}`
                    : m.on
                      ? "On · no reading yet"
                      : "Off · no reading yet"}
                </span>
              </h3>
              {lines.length > 0 ? (
                <dl className="ui-pane-facts">
                  {lines.map((line) => (
                    <div key={line.name}>
                      <dt>{line.name}</dt>
                      <dd className={cn(line.look && "ui-mhealth-look")}>{line.text}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-text-muted">
                  Memory, disk and load show here after this computer reports them.
                </p>
              )}
            </div>
          );
        })
      )}
    </SystemBlock>
  );
}
