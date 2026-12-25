import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { MACHINES_COPY } from "@/config/machines";
import type { ServerView } from "@/lib/machines/own-servers";
import { cn } from "@/lib/utils";
import { MachinePicture } from "./look";
import { machineHref } from "@/lib/machines/machine-href";

const C = MACHINES_COPY.ownServer;

/** On or not, as its company says it; for one typed in, that Loki cannot see it. */
export function ServerState({ server }: { server: ServerView }) {
  if (server.state === "unknown") return <span className="ui-mstate">{C.unseen}</span>;
  const on = server.state === "running";
  return (
    <span className={cn("ui-mstate", on && "ui-mstate-on")}>
      <span
        className={cn("ui-dot", on ? "ui-dot-positive" : "ui-dot-neutral")}
        aria-hidden="true"
      />
      {C.states[server.state]}
    </span>
  );
}

/** One rented server on Compute: like a machine's card, and it opens its page. */
export function ServerTile({ server }: { server: ServerView }) {
  const where = [server.company, server.place].filter(Boolean).join(", ");
  return (
    <section className="ui-mtile" aria-label={server.name}>
      <div className="flex items-center gap-4">
        <MachinePicture look="server" on={server.state === "running"} />
        <span className="ui-mrow-id">
          <Link href={machineHref(server.key)} className="ui-mtile-link">
            {server.name}
          </Link>
          <ServerState server={server} />
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-0.5 text-sm text-text-secondary">
        {server.size && <p>{server.size}</p>}
        {where && <p>{where}</p>}
        {server.price && <p>{server.price}</p>}
        {!server.size && !where && !server.price && <p>{server.note || C.typed}</p>}
      </div>
    </section>
  );
}
