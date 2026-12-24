import { Server } from "lucide-react";
import type { MachineServer } from "@/app/api/machines/route";
import { cn } from "@/lib/utils";

/** A server of the person's own hosting account: looked at, never worked on. */
export function WatchedServer({ server }: { server: MachineServer }) {
  const on = server.state === "running";
  return (
    <section className="ui-mrow" aria-label={server.name}>
      <div className="ui-mrow-head">
        <span className="ui-mrow-icon" aria-hidden="true">
          <Server className="h-5 w-5" />
        </span>
        <span className="ui-mrow-id">
          <span className="ui-mrow-name">{server.name}</span>
          <span className="ui-mrow-kind">
            {[
              server.place,
              server.size,
              server.price,
              server.usedByLoki ? "Loki works here" : "Watch only",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-sm text-text-secondary">
          <span
            className={cn("ui-dot", on ? "ui-dot-positive" : "ui-dot-neutral")}
            aria-hidden="true"
          />
          {on ? "On" : server.state === "busy" ? "Changing" : "Off"}
        </span>
      </div>
    </section>
  );
}
