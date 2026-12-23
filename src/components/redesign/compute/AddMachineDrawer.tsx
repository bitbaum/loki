"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Bot, KeyRound, Laptop, Tag } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { MACHINES_COPY as C } from "@/config/machines";
import type { MachinesResponse } from "@/app/api/machines/route";
import { ServersSection } from "@/components/machines/ServersSection";

/** Four doors: a computer you own, a server you rent, more power, a robot. */
export function AddMachineDrawer({
  onClose,
  servers,
  role,
  onServersChange,
}: {
  onClose: () => void;
  servers?: MachinesResponse["servers"];
  role?: MachinesResponse["role"];
  onServersChange?: () => void;
}) {
  const titleId = useId();
  const [hetzner, setHetzner] = useState(false);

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
        </div>
      </div>

      <div className="ui-madd">
        <KeyRound className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">Connect a server you rent</p>
          <p className="text-sm text-text-secondary">
            Paste a read-only Hetzner key. Loki lists your servers, their size and monthly price. It
            never starts, stops or changes them.
          </p>
          {hetzner && servers && role && onServersChange ? (
            <div className="mt-3">
              <ServersSection servers={servers} role={role} onChange={onServersChange} />
            </div>
          ) : (
            <button
              type="button"
              className="ui-btn-secondary mt-3 min-h-11"
              onClick={() => setHetzner(true)}
            >
              Connect Hetzner
            </button>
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
