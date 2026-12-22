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
  const on = all.filter((m) => m.online && infoOf.get(m.id));
  const off = all.length - on.length;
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
      {on.length === 0 ? (
        <p className="text-sm text-text-muted">
          No computer is reporting right now.
          {off > 0 ? " Open Loki Desktop on one and its readings show here." : ""}
        </p>
      ) : (
        on.map((m) => (
          <div key={m.id} className="ui-mhealth">
            <h3 className="ui-mhealth-name">
              {m.channel === "cloud" ? MACHINES_COPY.loki.title : (m.name ?? "Computer")}
              <span>{readAgo(m.lastSeenAt, now)}</span>
            </h3>
            <dl className="ui-pane-facts">
              {healthLines(infoOf.get(m.id)!).map((line) => (
                <div key={line.name}>
                  <dt>{line.name}</dt>
                  <dd className={cn(line.look && "ui-mhealth-look")}>{line.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))
      )}
    </SystemBlock>
  );
}
