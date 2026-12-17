"use client";

import { createContext, useContext } from "react";
import { PlanBadge } from "./PlanBadge";
import { planBadgeProps, type PlanFacts } from "@/lib/plan-badge";

/**
 * The signed-in person's plan, read once on the server (app layout) and
 * handed to the shell: the top bar and the account menu show the same badge
 * from the same facts, and neither asks the server again.
 */
const PlanFactsContext = createContext<PlanFacts | null>(null);

export const PlanFactsProvider = PlanFactsContext.Provider;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** The top bar's one-line badge. Nothing for the operator or before the facts arrive. */
export function TopbarPlanBadge() {
  const facts = useContext(PlanFactsContext);
  const props = facts ? planBadgeProps(facts, { formatDate }) : null;
  return props ? (
    <span className="hidden md:inline-flex">
      <PlanBadge {...props} compact />
    </span>
  ) : null;
}

/** The account menu's badge: the plan, its end, and the sentence that sells the next one. */
export function MenuPlanBadge() {
  const facts = useContext(PlanFactsContext);
  const props = facts ? planBadgeProps(facts, { formatDate, layout: "stack" }) : null;
  return props ? <PlanBadge {...props} /> : null;
}

/**
 * Free with no key of their own: the one person frontier models are locked
 * for. False for the operator, a held plan, an own key, or facts not read.
 */
export function useFrontierLocked(): boolean {
  const facts = useContext(PlanFactsContext);
  const props = facts ? planBadgeProps(facts, { formatDate }) : null;
  return props?.status === "free";
}
