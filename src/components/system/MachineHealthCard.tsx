import Link from "next/link";
import { listMachines } from "@/db/queries/machines";
import { healthLines } from "@/lib/machines/health-lines";
import { knownMachines } from "@/lib/machines/identity";
import { MACHINES_COPY } from "@/config/machines";
import { cn } from "@/lib/utils";
import { SystemBlock, SystemBlockHeader } from "./SystemBlock";

/** How long ago the readings are, in words that stay true for a slow page. */
function readAgo(at: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (minutes < 1) return "read just now";
  return minutes === 1 ? "read 1 minute ago" : `read ${minutes} minutes ago`;
}

/**
 * Each computer that is on, in plain words (redesign sheet u-machine-health):
 * memory, swap, disk and load, as the computer itself last reported them.
 */
export async function MachineHealthCard({ userId }: { userId: string }) {
  const rows = await listMachines(userId).catch(() => null);
  if (!rows) return null;
  const now = new Date().getTime();
  const infoOf = new Map(rows.map((r) => [r.machineId, r.info]));
  const all = knownMachines(rows, now);
  // Last readings stay on the page when a computer is off: a person still
  // needs memory, swap and disk in plain words (sheet u-machine-health).
  // A computer that has never sent a reading is still listed, so Health
  // names the same machines Compute does.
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
          const info = infoOf.get(m.id);
          return (
            <div key={m.id} className="ui-mhealth">
              <h3 className="ui-mhealth-name">
                {m.channel === "cloud" ? MACHINES_COPY.loki.title : (m.name ?? "Computer")}
                <span>
                  {info
                    ? m.online
                      ? readAgo(m.lastSeenAt, now)
                      : `Off · last reading ${readAgo(m.lastSeenAt, now)}`
                    : m.online
                      ? "On · no reading yet"
                      : "Off · no reading yet"}
                </span>
              </h3>
              {info ? (
                <dl className="ui-pane-facts">
                  {healthLines(info).map((line) => (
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
