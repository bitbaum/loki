"use client";

import { useId } from "react";
import Link from "next/link";
import { KeyRound, Laptop, Server } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import type { MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { ConnectHetzner, DisconnectHetzner } from "./HetznerAccount";

/** "Add a machine": what each kind is good for, and how to connect it. */
export function AddMachineDialog({
  servers,
  keyFirst = false,
  onChange,
  onClose,
}: {
  /** Absent when the machines could not be read; connecting still works. */
  servers?: MachinesResponse["servers"];
  /** Opened to replace a key Hetzner no longer accepts: the field is ready. */
  keyFirst?: boolean;
  onChange: () => void;
  onClose: () => void;
}) {
  const addTitle = useId();
  return (
    <Modal onClose={onClose} position="bottom-mobile" labelledBy={addTitle}>
      <h2 id={addTitle} className="text-base font-semibold text-text-primary">
        {C.add.title}
      </h2>
      <div className="ui-madd">
        <Laptop className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">{C.add.computer.title}</p>
          <p className="text-sm text-text-secondary">{C.add.computer.why}</p>
          <p className="mt-1 text-sm text-text-secondary">{C.add.computer.goodFor}</p>
          <ol className="ui-install-steps mt-2">
            {C.computer.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <Link href="/download" className="ui-btn-primary mt-3 min-h-11">
            {C.computer.action}
          </Link>
        </div>
      </div>
      <div className="ui-madd">
        <Server className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">{C.add.ownServer.title}</p>
          <p className="text-sm text-text-secondary">{C.add.ownServer.why}</p>
          <p className="mt-1 text-sm text-text-secondary">{C.add.ownServer.goodFor}</p>
          <ol className="ui-install-steps mt-2">
            {C.add.ownServer.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <Link href="/settings#agent" className="ui-btn-secondary mt-3 min-h-11">
            {C.add.ownServer.action}
          </Link>
        </div>
      </div>
      <div className="ui-madd">
        <KeyRound className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">{C.add.server.title}</p>
          <p className="text-sm text-text-secondary">{C.add.server.why}</p>
          <p className="mt-1 text-sm text-text-secondary">{C.add.server.goodFor}</p>
          {servers?.connected && servers.ok ? (
            <div className="mt-3">
              <p className="text-sm text-text-primary">{C.servers.connected}</p>
              <DisconnectHetzner onChange={onChange} />
            </div>
          ) : (
            <ConnectHetzner
              startOpen={keyFirst}
              onConnected={() => {
                onChange();
                onClose();
              }}
            />
          )}
        </div>
      </div>
      <details className="mt-3 text-sm text-text-secondary">
        <summary className="cursor-pointer">{C.add.notYet.title}</summary>
        <p className="mt-2">{C.add.notYet.body}</p>
      </details>
      <p className="mt-3 text-sm">
        <Link href="/docs/compute#machine" className="underline underline-offset-2">
          {C.add.learn}
        </Link>
      </p>
    </Modal>
  );
}
