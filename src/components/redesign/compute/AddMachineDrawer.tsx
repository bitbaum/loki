"use client";

import { useId } from "react";
import Link from "next/link";
import { Bot, KeyRound, Laptop, Tag } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { MACHINES_COPY as C } from "@/config/machines";
import type { MachinesResponse } from "@/app/api/machines/route";
import { ConnectHetzner } from "@/components/machines/HetznerAccount";

/** Four doors: a computer you own, a server you rent, more power, a robot. */
export function AddMachineDrawer({
  onClose,
  servers,
  keyFirst = false,
  onServersChange,
}: {
  onClose: () => void;
  /** Absent when the machines could not be read; connecting still works. */
  servers?: MachinesResponse["servers"];
  /** Opened to replace a key Hetzner no longer accepts: the field is ready. */
  keyFirst?: boolean;
  onServersChange: () => void;
}) {
  const titleId = useId();

  return (
    <Modal onClose={onClose} position="bottom-mobile" size="lg" labelledBy={titleId}>
      <h2 id={titleId} className="text-base font-semibold text-text-primary">
        Add a machine
      </h2>
      <p className="text-sm text-text-secondary">
        Every door is optional. Loki Cloud is always there.
      </p>

      <div className="ui-madd">
        <Laptop className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">Connect a computer you own</p>
          <p className="text-sm text-text-secondary">
            Install Loki Desktop on a laptop or desktop. It appears here within a minute and works
            while it is on.
          </p>
          <Link href="/download" className="ui-btn-primary mt-3 min-h-11">
            Get Loki Desktop
          </Link>
          <p className="mt-2 text-sm text-text-secondary">
            On Tlonix it is built in: switch on tlonix.loki.enable, then run{" "}
            <code>tlonix-loki sign-in</code>.
          </p>
        </div>
      </div>

      <div className="ui-madd">
        <KeyRound className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">Connect a server you rent</p>
          <p className="text-sm text-text-secondary">{C.add.server.why}</p>
          <p className="mt-1 text-sm text-text-secondary">
            To let Loki work on one,{" "}
            <Link href="/settings#agent" className="underline underline-offset-2" onClick={onClose}>
              make an agent token
            </Link>{" "}
            and run its command on the server.
          </p>
          {servers?.connected && servers.ok ? (
            <p className="mt-3 text-sm text-text-primary">
              {C.servers.connected}. You can disconnect it in the list of servers.
            </p>
          ) : (
            <ConnectHetzner
              startOpen={keyFirst}
              onConnected={() => {
                onServersChange();
                onClose();
              }}
            />
          )}
        </div>
      </div>

      <div className="ui-madd">
        <Tag className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">More power</p>
          <p className="text-sm text-text-secondary">
            See servers and GPUs with their price. Loki suggests, you decide. Nothing is bought
            here.
          </p>
          <Link href="/compute/more" className="ui-btn-secondary mt-3 min-h-11" onClick={onClose}>
            See options
          </Link>
        </div>
      </div>

      <div className="ui-madd">
        <Bot className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">Add a robot</p>
          <p className="text-sm text-text-secondary">
            Register a robot to see its status here. Start and stop come when a connector exists.
          </p>
          <Link href="/robots" className="ui-btn-secondary mt-3 min-h-11" onClick={onClose}>
            Add a robot
          </Link>
        </div>
      </div>

      <p className="text-sm text-text-tertiary">
        Nothing here costs money. Renting or buying is only ever a suggestion with its price, and it
        needs your yes.
      </p>
      <p className="text-sm">
        <Link href="/docs/compute#machine" className="underline underline-offset-2">
          {C.add.learn}
        </Link>
      </p>
    </Modal>
  );
}
