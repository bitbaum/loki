"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Bot, Check, Laptop, Plus, Server } from "lucide-react";
import type { MachinesResponse } from "@/app/api/machines/route";
import { COMPUTE_COMPLETE_KEY as KEY } from "@/config/brand-storage";
import { MACHINES_COPY } from "@/config/machines";
import { computeFound } from "@/lib/compute/is-that-everything";

const C = MACHINES_COPY.everything;
const CHANGED = "loki:compute-complete";

const subscribe = (change: () => void) => {
  window.addEventListener(CHANGED, change);
  return () => window.removeEventListener(CHANGED, change);
};
const read = (): string => {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};

/**
 * Loki cannot see a computer nobody connected, so it shows what it has and
 * asks. "That's everything" puts it away until something is added or goes.
 */
export function IsThatEverything({
  view,
  onAdd,
}: {
  view: MachinesResponse;
  onAdd: (what: "computer" | "server") => void;
}) {
  const found = computeFound(view);
  const answered = useSyncExternalStore(subscribe, read, () => found.mark);
  if (answered === found.mark) return null;
  const done = () => {
    try {
      window.localStorage.setItem(KEY, found.mark);
    } catch {
      /* a private window forgets it */
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  const rows = [
    { key: "computer", icon: Laptop, words: C.computers, names: found.computers },
    { key: "server", icon: Server, words: C.servers, names: found.servers },
    { key: "ai", icon: Bot, words: C.ai, names: found.ai },
  ] as const;
  return (
    <section className="ui-mgroup" aria-labelledby="compute-everything">
      <h2 id="compute-everything" className="ui-mgroup-title">
        {C.title}
      </h2>
      <div className="ui-mrow gap-1 p-4">
        <p className="text-sm text-text-secondary">{C.why}</p>
        <ul className="flex flex-col">
          {rows.map(({ key, icon: Icon, words, names }) => (
            <li key={key} className="flex items-center gap-3 py-2">
              <Icon className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-text-primary">{words.title}</span>
                <span className="block text-sm text-text-secondary">
                  {names.length ? names.join(", ") : words.none}
                </span>
              </span>
              {key === "ai" ? (
                <Link href="/compute/ai" className="ui-btn-secondary min-h-11 shrink-0">
                  <Plus className="h-4 w-4" aria-hidden="true" /> {C.add}
                  <span className="sr-only"> {words.title}</span>
                </Link>
              ) : (
                <button
                  type="button"
                  className="ui-btn-secondary min-h-11 shrink-0"
                  onClick={() => onAdd(key)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" /> {C.add}
                  <span className="sr-only"> {words.title}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
        <button type="button" className="ui-btn-ghost min-h-11 self-start px-2" onClick={done}>
          <Check className="h-4 w-4" aria-hidden="true" /> {C.done}
        </button>
      </div>
    </section>
  );
}
