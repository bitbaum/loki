"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Cloud, Laptop } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { usePoll } from "@/hooks/use-poll";
import type { MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { MachineCardView } from "./MachineCardView";
import { ServersSection } from "./ServersSection";

/**
 * The computers a person's work runs on (docs/architecture/machines-and-
 * engines.md), the same page for every account — Agata's shows her own, as
 * George's shows his (G, 7 Dec 2026: "Full page, her own").
 *
 * Read top to bottom it answers: where does my work run (Loki's computers,
 * always there), and what could I add if I want to — my own computer, my own
 * servers. Each optional part says what it is for and exactly what to do, in
 * words a person without servers understands.
 */
export function MachinesView() {
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);

  return (
    <PageLayout title={C.title} subtitle={C.intro} maxWidth="max-w-3xl">
      {loading && !data ? (
        <p className="text-sm text-text-secondary">Looking at your machines…</p>
      ) : data ? (
        <div className="flex flex-col gap-3">
          {data.loki ? (
            <MachineCardView m={data.loki} icon={Cloud} onChange={refetch} />
          ) : (
            <section className="ui-machine" aria-label={C.loki.title}>
              <header className="ui-machine-head">
                <Cloud className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <h2 className="ui-machine-name">{C.loki.title}</h2>
                  <p className="ui-machine-kind">{C.loki.client}</p>
                </div>
              </header>
            </section>
          )}

          {data.computer ? (
            <MachineCardView m={data.computer} icon={Laptop} onChange={refetch} />
          ) : (
            <section className="ui-machine" aria-label={C.computer.title}>
              <header className="ui-machine-head">
                <Laptop className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <h2 className="ui-machine-name">
                    {C.computer.title}{" "}
                    <span className="ui-machine-optional">{C.computer.optional}</span>
                  </h2>
                  <p className="ui-machine-kind">{C.computer.why}</p>
                </div>
              </header>
              <BrowserFacts />
              <ol className="ui-machine-steps">
                {C.computer.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <div>
                <Link href="/download" className="ui-btn-primary min-h-11">
                  {C.computer.action}
                </Link>
              </div>
            </section>
          )}

          <ServersSection servers={data.servers} role={data.role} onChange={refetch} />
        </div>
      ) : (
        <p className="text-sm text-text-secondary">Machines did not load. Reload the page.</p>
      )}
    </PageLayout>
  );
}

/** "Linux · 4 cores · at least 8 GB memory", as the browser reports it —
 *  only what it knows: no memory figure where it gives none, capped where it
 *  caps. Read on the client; the server has no browser to ask. */
function browserFacts(): string | null {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    userAgentData?: { platform?: string };
  };
  const platform = (nav.userAgentData?.platform || nav.platform || "")
    .replace(/^Linux.*/, "Linux")
    .replace(/^Win.*/, "Windows")
    .replace(/^Mac.*/, "macOS");
  const parts = [
    platform || null,
    nav.hardwareConcurrency ? `${nav.hardwareConcurrency} cores` : null,
    nav.deviceMemory ? `at least ${nav.deviceMemory} GB memory` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const noSubscribe = () => () => {};

function BrowserFacts() {
  const facts = useSyncExternalStore(noSubscribe, browserFacts, () => null);
  if (!facts) return null;
  return (
    <dl className="ui-machine-facts">
      <dt>{C.computer.fromBrowser}</dt>
      <dd>{facts}</dd>
    </dl>
  );
}
