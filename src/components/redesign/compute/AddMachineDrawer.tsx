"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Bot, KeyRound, Laptop, SquareTerminal, Tag } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { MACHINES_COPY as C } from "@/config/machines";
import type { MachineCard, MachinesResponse } from "@/app/api/machines/route";
import { NameNewMachine } from "@/components/compute/machine/NameMachine";
import { GetLokiHere } from "@/components/compute/machine/GetLokiHere";
import { APP_URL } from "@/config/brand";
import { PairByCode } from "@/components/compute/machine/PairByCode";
import { CopyLine } from "@/components/ui/copy-line";
import { ConnectHetzner } from "@/components/machines/HetznerAccount";
import { AddServer } from "@/components/compute/machine/ServerForm";

/**
 * Add a computer: three steps, and it stays open until the new computer shows
 * up and asks what it is called. The other ways to get more stand below.
 */
export function AddMachineDrawer({
  onClose,
  servers,
  machines,
  keyFirst = false,
  codeFirst = false,
  serverFirst = false,
  onServersChange,
}: {
  onClose: () => void;
  /** Absent when the machines could not be read; connecting still works. */
  servers?: MachinesResponse["servers"];
  /** The machines there now: one that was not there on opening is the new one. */
  machines: MachineCard[];
  /** Opened to replace a key Hetzner no longer accepts: the field is ready. */
  keyFirst?: boolean;
  /** Opened from a machine that shows a code: the code field is ready. */
  codeFirst?: boolean;
  /** Opened to add a server: the drawer starts there. */
  serverFirst?: boolean;
  onServersChange: () => void;
}) {
  const titleId = useId();
  const [before] = useState(() => new Set(machines.map((m) => m.about.key)));
  const serverPart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (serverFirst) serverPart.current?.scrollIntoView({ block: "start" });
  }, [serverFirst]);
  const added = machines.find((m) => !before.has(m.about.key) && m.about.isNew && m.online);

  return (
    <Modal onClose={onClose} position="bottom-mobile" size="lg" labelledBy={titleId}>
      <h2 id={titleId} className="text-base font-semibold text-text-primary">
        {C.add.title}
      </h2>

      {/* Sent here by a machine: its question comes before every other way. */}
      {codeFirst && (
        <div className="ui-madd">
          <SquareTerminal className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <PairByCode autoFocus />
          </div>
        </div>
      )}

      <div className="ui-madd">
        <Laptop className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">The computer in front of you</p>
          <div className="mt-3">
            <GetLokiHere />
          </div>
          <p className="mt-2 text-sm text-text-tertiary">{C.add.another}</p>
          <div className="mt-3" role="status">
            {added ? (
              <>
                <p className="mb-2 font-medium text-status-positive">{C.add.found}</p>
                <NameNewMachine
                  machine={added}
                  onSaved={() => {
                    onServersChange();
                    onClose();
                  }}
                />
              </>
            ) : (
              <p className="text-sm text-text-tertiary">{C.add.waiting}</p>
            )}
          </div>
        </div>
      </div>

      <div className="ui-madd" ref={serverPart}>
        <SquareTerminal className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">{C.add.ownServer.title}</p>
          <p className="text-sm text-text-secondary">{C.add.ownServer.why}</p>
          <ol className="ui-msteps">
            {C.add.ownServer.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <CopyLine
            className="mt-3"
            label="Copy the command"
            text={`curl -fsSL ${APP_URL}/api/agent/install | node - init`}
          />
          {!codeFirst && (
            <div className="mt-3">
              <PairByCode />
            </div>
          )}
          <p className="mt-2 text-sm text-text-tertiary">{C.add.ownServer.goodFor}</p>
        </div>
      </div>

      <h3 className="ui-machine-engines-title">{C.add.more}</h3>

      <div className="ui-madd">
        <KeyRound className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">Connect a server you rent</p>
          <p className="text-sm text-text-secondary">{C.add.server.why}</p>
          <p className="mt-1 text-sm text-text-secondary">
            This only lists them. To let Loki work on one, use the code above.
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
          <AddServer
            onSaved={() => {
              onServersChange();
              onClose();
            }}
          />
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
