"use client";

import { Cpu } from "lucide-react";
import { ComputeMeter } from "./ComputeMeter";
import { WhereFrom } from "@/components/ui/where-from";
import { cn } from "@/lib/utils";
import { formatUsd, type LoadedPrices } from "@/lib/compute/price-list";

export type GpuCardModel = {
  id: string;
  name: string;
  model: string;
  provider: string | null;
  online: boolean;
  memoryMb: number | null;
  memoryUsedMb: number | null;
  sessionName: string | null;
  sessionHref: string | null;
  priceUsdPerHour: number | null;
  priceNote: string | null;
  paidBy: string;
  lastSeen: string | null;
};

export function gpuStateOf(card: GpuCardModel): {
  label: string;
  detail: string;
  tone: "ok" | "warn" | "bad";
} {
  if (!card.online) {
    return { label: "Billing", detail: "not reachable", tone: "bad" };
  }
  if (card.sessionName) {
    return { label: "Busy", detail: "1 session", tone: "ok" };
  }
  return { label: "Idle", detail: "no session", tone: "warn" };
}

export function GpuMachineCard({ card, onOpen }: { card: GpuCardModel; onOpen: () => void }) {
  const state = gpuStateOf(card);
  const used =
    card.memoryUsedMb === null || card.memoryMb === null
      ? null
      : card.memoryMb > 0
        ? card.memoryUsedMb / card.memoryMb
        : null;
  const memoryLine =
    card.memoryUsedMb === null
      ? "not reported"
      : card.memoryMb === null
        ? `${(card.memoryUsedMb / 1024).toFixed(1)} GB used`
        : `${(card.memoryUsedMb / 1024).toFixed(1)} GB used of ${(card.memoryMb / 1024).toFixed(0)} GB`;

  return (
    <section className="ui-mrow" aria-label={card.name}>
      <button type="button" className="ui-mrow-head flex-wrap lg:flex-nowrap" onClick={onOpen}>
        <span className="ui-mrow-icon" aria-hidden="true">
          <Cpu className="h-5 w-5" />
        </span>
        <span className="ui-mrow-id">
          <span className="ui-mrow-name">{card.name}</span>
          <span className="ui-mrow-kind">
            GPU · {card.model}
            {card.provider ? ` · ${card.provider}` : ""}
          </span>
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 text-sm",
            state.tone === "ok"
              ? "text-status-positive"
              : state.tone === "warn"
                ? "text-status-warning"
                : "text-status-negative",
          )}
        >
          <span
            className={cn(
              "ui-dot",
              state.tone === "ok"
                ? "ui-dot-positive"
                : state.tone === "warn"
                  ? "ui-dot-warning"
                  : "ui-dot-negative",
            )}
            aria-hidden="true"
          />
          {state.label}
          <span className="text-text-tertiary">{state.detail}</span>
        </span>
      </button>
      <div className="flex flex-col gap-3 border-t border-border-subtle px-4 py-3 sm:flex-row">
        <ComputeMeter
          label="GPU memory"
          line={memoryLine}
          used={used}
          of="gpus"
          readAt={card.lastSeen}
        />
      </div>
      <p className="ui-mrow-line">
        <span className="ui-mrow-line-label">Uses it</span>
        <span className="min-w-0 flex-1">
          {card.sessionName ?? "No session is using it"}
          {card.priceUsdPerHour !== null
            ? ` · ${formatUsd(card.priceUsdPerHour)} per hour`
            : " · Price not checked"}
          {` · ${card.paidBy}`}
        </span>
        <button
          type="button"
          className="ui-btn-ghost min-h-11 shrink-0 px-2 text-sm"
          onClick={onOpen}
        >
          Open
        </button>
      </p>
    </section>
  );
}

export function GpuOpen({ card, onClose }: { card: GpuCardModel; onClose: () => void }) {
  const state = gpuStateOf(card);
  return (
    <aside className="ui-card-shell flex flex-col gap-4 p-4" aria-label={`${card.name} detail`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-text-tertiary">
            GPU{card.provider ? ` · ${card.provider}` : ""}
          </p>
          <h2 className="text-base font-medium text-text-primary">{card.name}</h2>
          <p className="text-sm text-text-secondary">
            {card.model}
            {card.memoryMb !== null ? ` · ${(card.memoryMb / 1024).toFixed(0)} GB` : ""}
          </p>
        </div>
        <button type="button" className="ui-btn-ghost min-h-11 px-3" onClick={onClose}>
          Close
        </button>
      </div>
      <div>
        <p className="text-sm text-text-tertiary">Now</p>
        <p className="font-medium text-text-primary">
          {state.label} · {state.detail}
        </p>
        <p className="text-sm text-text-secondary">Session: {card.sessionName ?? "None"}</p>
        <p className="text-sm text-text-secondary">
          GPU memory:{" "}
          {card.memoryUsedMb === null
            ? "not reported"
            : `${(card.memoryUsedMb / 1024).toFixed(1)} GB used`}
          {card.memoryMb !== null ? ` of ${(card.memoryMb / 1024).toFixed(0)} GB` : ""}{" "}
          <WhereFrom of="gpus" readAt={card.lastSeen} />
        </p>
      </div>
      <div>
        <p className="text-sm text-text-tertiary">Who pays</p>
        <p className="text-sm text-text-secondary">
          Price:{" "}
          {card.priceUsdPerHour !== null
            ? `${formatUsd(card.priceUsdPerHour)} per GPU hour`
            : "Price not checked"}
          {card.priceNote ? ` · ${card.priceNote}` : ""}
        </p>
        <p className="text-sm text-text-secondary">Paid by: {card.paidBy}</p>
      </div>
    </aside>
  );
}

export function matchLambdaPrice(model: string, prices: LoadedPrices | null) {
  if (!prices) return null;
  const needle = model.replace(/^NVIDIA\s+/i, "").toLowerCase();
  return (
    prices.lambda_1x.find(
      (row) =>
        row.name.toLowerCase().includes(needle) ||
        needle.includes(row.name.replace(/^NVIDIA\s+/i, "").toLowerCase()),
    ) ?? null
  );
}
